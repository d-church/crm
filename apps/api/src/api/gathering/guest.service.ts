import { BadRequestException, Injectable } from '@nestjs/common';

import { AttendanceStatus, CareOrigin, HomeGroupRole, Prisma } from '@generated/prisma/client';
import { ActivityKind, PrismaService } from '@/infra/prisma/prisma.service';
import { ActivityService, type Actor } from '@/api/activity/activity.service';
import type { Viewer } from '@/api/access/visibility';

import { normalizeName, normalizeOptionalName, normalizePhone } from '@/api/person/normalize';

import { CreateNewcomerDto } from './dto/newcomer.dto';
import { GatheringService } from './gathering.service';

/** Скільки підказок показуємо й від скількох літер шукаємо. */
const SUGGESTIONS = 10;
const MIN_QUERY = 2;

/**
 * Гості на зустрічі домашньої групи.
 *
 * Гість — це людина, яка прийшла на цю зустріч, але в групі не числиться:
 * хтось із сусідньої домашки або з тієї ж спільноти. Окремої таблиці не треба,
 * це звичайна відмітка присутності — просто на людину поза складом групи.
 * Завдяки цьому гість автоматично зʼявляється як «був в іншій групі» у сітці
 * своєї власної групи, і її лідер бачить, що людина не зникла.
 *
 * Гість не входить у склад групи, не впливає на її відсоток і не відкриває
 * лідеру картку: у списку він лишається іменем і назвою своєї групи.
 */
@Injectable()
export class GuestService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly gatheringService: GatheringService,
    private readonly activityService: ActivityService,
  ) {}

  /**
   * Кого можна дописати гостем. Шукаємо не по всій церкві, а по спільнотах, до
   * яких належить сама група: лідер домашки не має отримувати довідник церкви
   * через поле пошуку.
   */
  public async pool(gatheringId: string, query: string, viewer: Viewer): Promise<GuestChoice[]> {
    const homeGroupId = await this.homeGroupOf(gatheringId, viewer);
    const trimmed = query.trim();

    if (trimmed.length < MIN_QUERY) return [];

    const [communityIds, taken] = await Promise.all([
      this.communitiesOf(homeGroupId),
      this.takenIds(gatheringId, homeGroupId),
    ]);

    if (communityIds.length === 0) return [];

    const people = await this.prismaService.person.findMany({
      where: {
        communities: { some: { id: { in: communityIds } } },
        id: { notIn: taken },
        OR: [
          { firstName: { contains: trimmed, mode: 'insensitive' } },
          { lastName: { contains: trimmed, mode: 'insensitive' } },
        ],
      },
      select: GUEST_SELECT,
      orderBy: [{ lastName: { sort: 'asc', nulls: 'last' } }, { firstName: 'asc' }],
      take: SUGGESTIONS,
    });

    return people.map(toGuestChoice);
  }

  /** Хто вже дописаний гостем на цій зустрічі. */
  public async list(gatheringId: string, viewer: Viewer): Promise<GuestChoice[]> {
    const homeGroupId = await this.homeGroupOf(gatheringId, viewer);
    const members = await this.memberIds(homeGroupId);

    const marks = await this.prismaService.attendance.findMany({
      where: { gatheringId, personId: { notIn: members } },
      select: { person: { select: GUEST_SELECT } },
      orderBy: [
        { person: { lastName: { sort: 'asc', nulls: 'last' } } },
        { person: { firstName: 'asc' } },
      ],
    });

    return marks.map(({ person }) => toGuestChoice(person));
  }

  public async add(
    gatheringId: string,
    personIds: string[],
    viewer: Viewer,
    markedBy: { id: string | null; name: string },
  ): Promise<{ added: number }> {
    const homeGroupId = await this.homeGroupOf(gatheringId, viewer);
    const communityIds = await this.communitiesOf(homeGroupId);
    const members = await this.memberIds(homeGroupId);

    // Дописати можна лише того, хто справді в пулі: інакше через цей маршрут
    // можна було б проставити відмітку будь-кому в церкві за одним лише id.
    const allowed = await this.prismaService.person.findMany({
      where: {
        id: { in: personIds, notIn: members },
        communities: { some: { id: { in: communityIds } } },
      },
      select: { id: true },
    });

    if (allowed.length === 0) return { added: 0 };

    const { count } = await this.prismaService.attendance.createMany({
      data: allowed.map(({ id }) => ({
        gatheringId,
        personId: id,
        status: AttendanceStatus.PRESENT,
        markedById: markedBy.id,
        markedByName: markedBy.name,
      })),
      skipDuplicates: true,
    });

    return { added: count };
  }

  /**
   * Завести людину, якої в базі ще немає, просто з зустрічі.
   *
   * Раніше це могли тільки адмін і конект, і правило було розумне: лідер не має
   * добирати собі людей зі списку церкви. Але тут нікого не добирають — людина
   * вже прийшла й сидить у кімнаті, і єдина альтернатива написати комусь у
   * телеграм і чекати.
   *
   * Видимість від цього не розширюється. Спільноту беремо з самої групи, а не з
   * областей доступу — інакше лідеру довелося б видати область на спільноту, і
   * він побачив би всі дві сотні її людей замість дванадцяти своїх. Бачити
   * новенького він буде через опіку: хто завів, той і попечитель.
   *
   * Друга опіка, з походженням CONNECT, кладе людину на борду конекту: церква
   * має знати про кожного нового, навіть якщо зустріли його не на заході.
   */
  public async createNewcomer(
    gatheringId: string,
    dto: CreateNewcomerDto,
    viewer: Viewer,
    actor: Actor,
  ): Promise<GuestChoice> {
    const { homeGroupId, startsAt } = await this.gatheringOf(gatheringId, viewer);
    const day = new Date(startsAt.toISOString().slice(0, 10));

    const [communityIds, leaderId, eventTypeId] = await Promise.all([
      this.communitiesOf(homeGroupId),
      this.leaderOf(homeGroupId),
      this.homeGroupEventType(),
    ]);

    const person = await this.prismaService.person.create({
      data: {
        // Лідер вводить це з телефона, між зустріччю й розмовою: номер прилетить
        // у якому завгодно вигляді. Правило те саме, що й для картки людини.
        firstName: normalizeName(dto.firstName),
        lastName: dto.lastName === undefined ? null : normalizeOptionalName(dto.lastName),
        phone: dto.phone === undefined ? null : normalizePhone(dto.phone),
        gender: dto.gender,
        homeGroupId,
        // Гість, а не учасник: прижився — лідер сам змінить на «регулярний».
        homeGroupRole: HomeGroupRole.GUEST,
        // Людина вперше зʼявилася саме на цій зустрічі, тож від неї й рахуємо:
        // ставити сьогоднішню дату на зустріч, яку відмічають заднім числом,
        // означало б викинути її ж із власного першого вечора.
        homeGroupJoinedAt: day,
        firstVisitAt: day,
        connectedBy: actor.name,
        ...(communityIds.length === 0
          ? {}
          : { communities: { connect: communityIds.map((id) => ({ id })) } }),
        ...(eventTypeId === null
          ? {}
          : {
              events: {
                create: { occurredAt: day, eventTypeId, title: 'Прийшов на домашню групу' },
              },
            }),
      },
      select: GUEST_SELECT,
    });

    await this.openCare(person.id, leaderId, viewer.personId, day);

    await this.prismaService.attendance.create({
      data: {
        gatheringId,
        personId: person.id,
        status: AttendanceStatus.PRESENT,
        markedById: actor.id,
        markedByName: actor.name,
      },
    });

    await this.activityService.log(
      person.id,
      [{ kind: ActivityKind.PERSON_CREATED, subject: 'person' }],
      actor,
    );

    return toGuestChoice(person);
  }

  public async remove(gatheringId: string, personId: string, viewer: Viewer): Promise<void> {
    const homeGroupId = await this.homeGroupOf(gatheringId, viewer);
    const members = await this.memberIds(homeGroupId);

    if (members.includes(personId)) {
      throw new BadRequestException('Це учасник групи, а не гість — його відмічають у списку');
    }

    await this.prismaService.attendance.deleteMany({ where: { gatheringId, personId } });
  }

  /** Гості бувають на домашній групі; на решті зібрань такого поняття немає. */
  private async homeGroupOf(gatheringId: string, viewer: Viewer): Promise<string> {
    return (await this.gatheringOf(gatheringId, viewer)).homeGroupId;
  }

  private async gatheringOf(
    gatheringId: string,
    viewer: Viewer,
  ): Promise<{ homeGroupId: string; startsAt: Date }> {
    const { homeGroupId, startsAt } = await this.gatheringService.findOne(gatheringId, viewer);

    if (homeGroupId === null) {
      throw new BadRequestException('Гостей дописують на зустрічі домашньої групи');
    }

    return { homeGroupId, startsAt };
  }

  /**
   * Опіка над новеньким.
   *
   * На пару «людина — попечитель» відкрита опіка може бути тільки одна, це
   * стереже унікальний індекс. А той, хто завів людину на своїй же групі, — це
   * і лідер, і той, хто її зустрів, тобто обидві опіки впираються в ту саму
   * пару. Тоді лишаємо CONNECT: вона каже і те саме, що сказала б HOME_GROUP,
   * і додатково кладе людину на борду конекту, щоб церква знала про новеньку.
   *
   * Лідер від цього нічого не втрачає: новенький у його групі, а групу йому
   * видно по області — опіка тут не для видимості, а для відповідальності.
   */
  private async openCare(
    personId: string,
    leaderId: string | null,
    creatorId: string | null,
    since: Date,
  ): Promise<void> {
    const rows = new Map<string, { origin: CareOrigin; since: Date }>();

    if (leaderId !== null && leaderId !== personId) {
      rows.set(leaderId, { origin: CareOrigin.HOME_GROUP, since });
    }

    // CONNECT ставиться останньою й перекриває HOME_GROUP на тій самій парі.
    if (creatorId !== null && creatorId !== personId) {
      rows.set(creatorId, { origin: CareOrigin.CONNECT, since });
    }

    if (rows.size === 0) return;

    await this.prismaService.personCare.createMany({
      data: [...rows].map(([caregiverId, rest]) => ({ personId, caregiverId, ...rest })),
      skipDuplicates: true,
    });
  }

  private async leaderOf(homeGroupId: string): Promise<string | null> {
    const group = await this.prismaService.homeGroup.findUnique({
      where: { id: homeGroupId },
      select: { leaderId: true },
    });

    return group?.leaderId ?? null;
  }

  /** Подія знайомства для новенького: він прийшов саме на домашню групу. */
  private async homeGroupEventType(): Promise<string | null> {
    const type = await this.prismaService.eventType.findFirst({
      where: { name: 'Домашня група', isArchived: false },
      select: { id: true },
    });

    return type?.id ?? null;
  }

  /** Спільноти, до яких належать учасники групи. */
  private async communitiesOf(homeGroupId: string): Promise<string[]> {
    const members = await this.prismaService.person.findMany({
      where: { homeGroupId },
      select: { communities: { select: { id: true } } },
    });

    return [...new Set(members.flatMap(({ communities }) => communities.map(({ id }) => id)))];
  }

  /** Склад групи разом із лідером — їх у гості не пропонуємо. */
  private async memberIds(homeGroupId: string): Promise<string[]> {
    const people = await this.prismaService.person.findMany({
      where: {
        OR: [{ homeGroupId }, { leadingHomeGroups: { some: { id: homeGroupId } } }],
      },
      select: { id: true },
    });

    return people.map(({ id }) => id);
  }

  /** Склад групи плюс ті, кого вже дописали гостем. */
  private async takenIds(gatheringId: string, homeGroupId: string): Promise<string[]> {
    const [members, marks] = await Promise.all([
      this.memberIds(homeGroupId),
      this.prismaService.attendance.findMany({
        where: { gatheringId },
        select: { personId: true },
      }),
    ]);

    return [...new Set([...members, ...marks.map(({ personId }) => personId)])];
  }
}

const GUEST_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  homeGroup: { select: { name: true } },
} as const satisfies Prisma.PersonSelect;

type GuestRow = Prisma.PersonGetPayload<{ select: typeof GUEST_SELECT }>;

const toGuestChoice = ({ homeGroup, ...person }: GuestRow): GuestChoice => ({
  ...person,
  homeGroupName: homeGroup?.name ?? null,
});

/**
 * Усе, що лідер дізнається про гостя: імʼя й назва його групи. Картка не
 * відкривається — ні звідси, ні зі списку присутніх.
 */
export type GuestChoice = {
  id: string;
  firstName: string;
  lastName: string | null;
  homeGroupName: string | null;
};
