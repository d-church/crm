import { BadRequestException, Injectable } from '@nestjs/common';

import { AttendanceStatus, Prisma } from '@generated/prisma/client';
import { PrismaService } from '@/infra/prisma/prisma.service';
import type { Viewer } from '@/api/access/visibility';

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
    const { homeGroupId } = await this.gatheringService.findOne(gatheringId, viewer);

    if (homeGroupId === null) {
      throw new BadRequestException('Гостей дописують на зустрічі домашньої групи');
    }

    return homeGroupId;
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
