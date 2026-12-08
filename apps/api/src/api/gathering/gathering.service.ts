import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { AttendanceStatus, Prisma } from '@generated/prisma/client';
import { gatheringWhere, narrow, visibilityFor, type Viewer } from '@/api/access/visibility';
import { isAdmin } from '@/api/access/writes';
import { PrismaService } from '@/infra/prisma/prisma.service';

import {
  CreateGatheringDto,
  FindGatheringsDto,
  MarkAttendanceDto,
  UpdateGatheringDto,
  type RepeatMode,
} from './dto/gathering.dto';

const SCOPE_KEYS = ['communityId', 'homeGroupId', 'ministryId', 'trainingId'] as const;

const GATHERING_INCLUDE = {
  type: { select: { id: true, name: true } },
  community: { select: { id: true, name: true } },
  homeGroup: { select: { id: true, name: true } },
  ministry: { select: { id: true, name: true } },
  training: { select: { id: true, name: true } },
  _count: { select: { attendances: true } },
} as const satisfies Prisma.GatheringInclude;

const PERSON_BRIEF = { id: true, firstName: true, lastName: true } as const;

/**
 * Відколи домашню групу треба відмічати повністю. Усе, що раніше, лишається як є:
 * там порожні клітинки вже дозаписані міграцією, а решту ніхто не відтворить.
 */
const FULL_MARKING_SINCE = new Date('2026-12-08T00:00:00.000Z');

/** Дата без часу — для порівняння з полями `@db.Date`. */
const dayOf = (date: Date): Date => new Date(date.toISOString().slice(0, 10));

/**
 * Чи треба відмітити всіх, перш ніж зберегти. Правило лише для домашніх груп:
 * на недільному служінні повного списку не буває, там відмічають вибірково.
 */
const requiresFullMarking = (gathering: { homeGroupId: string | null; startsAt: Date }): boolean =>
  gathering.homeGroupId !== null && gathering.startsAt >= FULL_MARKING_SINCE;

/**
 * Календар зібрань і відмітки присутності.
 *
 * Зібрання без області — загальноцерковне, його бачать усі. Решта видно тим, кому
 * довірено відповідну область, і це та сама умова, що ріже людей у решті системи.
 */
@Injectable()
export class GatheringService {
  constructor(private readonly prismaService: PrismaService) {}

  public async findAll(query: FindGatheringsDto, viewer: Viewer): Promise<Gathering[]> {
    const period: Prisma.GatheringWhereInput = {
      ...(query.from || query.to
        ? {
            startsAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(`${query.to.slice(0, 10)}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    };
    const visible = gatheringWhere(viewer);

    const gatherings = await this.prismaService.gathering.findMany({
      where: visible === undefined ? period : { AND: [period, visible] },
      include: GATHERING_INCLUDE,
      orderBy: { startsAt: 'asc' },
    });

    return this.withPresentCounts(gatherings);
  }

  /**
   * Скільки людей було. Prisma не дає двох різних лічильників в одному `_count`,
   * тож присутніх рахуємо одним додатковим запитом на всю сторінку, а не на кожне
   * зібрання окремо.
   */
  private async withPresentCounts(gatherings: Gathering[]): Promise<Gathering[]> {
    if (gatherings.length === 0) return gatherings;

    const counts = await this.prismaService.attendance.groupBy({
      by: ['gatheringId'],
      where: {
        gatheringId: { in: gatherings.map(({ id }) => id) },
        status: AttendanceStatus.PRESENT,
      },
      _count: { _all: true },
    });
    const present = new Map(counts.map((row) => [row.gatheringId, row._count._all]));

    return gatherings.map((gathering) => ({
      ...gathering,
      presentCount: present.get(gathering.id) ?? 0,
      requiresFullMarking: requiresFullMarking(gathering),
    }));
  }

  public async findOne(id: string, viewer: Viewer): Promise<Gathering> {
    const visible = gatheringWhere(viewer);
    const gathering = await this.prismaService.gathering.findFirst({
      where: visible === undefined ? { id } : { AND: [{ id }, visible] },
      include: GATHERING_INCLUDE,
    });

    if (!gathering) throw new NotFoundException('Gathering not found');

    const [withCount] = await this.withPresentCounts([gathering]);

    return withCount;
  }

  /**
   * Створює зібрання, а за потреби — одразу серію наперед. Повного движка
   * повторень тут немає навмисно: кожне зібрання далі живе окремо, його можна
   * перенести, перейменувати чи видалити, не зачепивши решту.
   */
  public async create(dto: CreateGatheringDto, viewer: Viewer): Promise<Gathering[]> {
    const scope = this.assertSingleScope(dto);

    this.assertMayManage(scope, viewer);

    const { repeat, occurrences = 1, ...rest } = dto;
    const starts = this.occurrenceDates(new Date(dto.startsAt), repeat, occurrences);

    const created = await this.prismaService.$transaction(
      starts.map((startsAt) =>
        this.prismaService.gathering.create({
          data: {
            typeId: rest.typeId,
            title: rest.title ?? null,
            note: rest.note ?? null,
            guestCount: rest.guestCount ?? 0,
            startsAt,
            ...scope,
          },
          include: GATHERING_INCLUDE,
        }),
      ),
    );

    return this.withPresentCounts(created);
  }

  public async update(id: string, dto: UpdateGatheringDto, viewer: Viewer): Promise<Gathering> {
    await this.findOne(id, viewer);

    const updated = await this.prismaService.gathering.update({
      where: { id },
      data: {
        ...(dto.typeId === undefined ? {} : { typeId: dto.typeId }),
        ...(dto.title === undefined ? {} : { title: dto.title }),
        ...(dto.note === undefined ? {} : { note: dto.note }),
        ...(dto.guestCount === undefined ? {} : { guestCount: dto.guestCount }),
        ...(dto.startsAt === undefined ? {} : { startsAt: new Date(dto.startsAt) }),
      },
      include: GATHERING_INCLUDE,
    });
    const [withCount] = await this.withPresentCounts([updated]);

    return withCount;
  }

  public async remove(id: string, viewer: Viewer): Promise<Gathering> {
    const gathering = await this.findOne(id, viewer);

    await this.prismaService.gathering.delete({ where: { id } });

    return gathering;
  }

  /**
   * Кого користувач може відмітити на цьому зібранні: своїх людей і себе самого.
   * Себе — навіть якщо він не входить у жодну свою область: інакше лідер служіння
   * не міг би відмітити власну присутність на загальноцерковному.
   */
  public async roster(id: string, viewer: Viewer): Promise<RosterEntry[]> {
    return this.rosterOf(await this.findOne(id, viewer), viewer);
  }

  private async rosterOf(gathering: Gathering, viewer: Viewer): Promise<RosterEntry[]> {
    const { rows } = visibilityFor(viewer);

    const scoped = this.scopeOf(gathering);
    // На зібранні групи чи служіння відмічають її учасників, а не всіх своїх.
    const belongs = scoped ? this.membersOf(scoped, gathering.startsAt) : {};
    const where =
      rows === undefined
        ? belongs
        : {
            OR: [narrow(belongs, rows), ...(viewer.personId ? [{ id: viewer.personId }] : [])],
          };

    const [people, marks] = await Promise.all([
      this.prismaService.person.findMany({
        where,
        select: PERSON_BRIEF,
        orderBy: [{ lastName: { sort: 'asc', nulls: 'last' } }, { firstName: 'asc' }],
      }),
      this.prismaService.attendance.findMany({
        where: { gatheringId: gathering.id },
        select: { personId: true, status: true },
      }),
    ]);
    const byPerson = new Map(marks.map(({ personId, status }) => [personId, status]));

    return people.map((person) => ({ ...person, status: byPerson.get(person.id) ?? null }));
  }

  /**
   * Хто був і кого не було. На відміну від списку для відмічання, тут лише ті,
   * кого вже відмітили — і тільки ті з них, кого користувачу видно.
   */
  public async attendance(id: string, viewer: Viewer): Promise<AttendanceEntry[]> {
    await this.findOne(id, viewer);

    const { rows } = visibilityFor(viewer);
    const marks = await this.prismaService.attendance.findMany({
      where: { gatheringId: id, ...(rows === undefined ? {} : { person: rows }) },
      select: { status: true, person: { select: PERSON_BRIEF } },
      orderBy: [
        { person: { lastName: { sort: 'asc', nulls: 'last' } } },
        { person: { firstName: 'asc' } },
      ],
    });

    return marks.map(({ status, person }) => ({ ...person, status }));
  }

  /** Відмітки зберігаються пачкою: лідер проставляє галочки й тисне «зберегти» раз. */
  public async mark(
    id: string,
    { marks }: MarkAttendanceDto,
    viewer: Viewer,
    markedBy: { id: string | null; name: string },
  ): Promise<{ saved: number }> {
    const gathering = await this.findOne(id, viewer);
    const roster = await this.rosterOf(gathering, viewer);
    const allowed = new Set(roster.map((entry) => entry.id));
    const permitted = marks.filter((mark) => allowed.has(mark.personId));

    this.assertComplete(gathering, roster, permitted);

    if (permitted.length === 0) return { saved: 0 };

    await this.prismaService.$transaction(
      permitted.map(({ personId, status }) =>
        this.prismaService.attendance.upsert({
          where: { gatheringId_personId: { gatheringId: id, personId } },
          create: {
            gatheringId: id,
            personId,
            status,
            markedById: markedBy.id,
            markedByName: markedBy.name,
          },
          update: { status, markedById: markedBy.id, markedByName: markedBy.name },
        }),
      ),
    );

    return { saved: permitted.length };
  }

  /**
   * На домашній групі не можна лишити людину без відмітки.
   *
   * Лідери заповнюють список одразу після зустрічі й пам'ятають, хто був, тому
   * порожня клітинка — не «невідомо», а недороблена робота. Раніше зберегти
   * можна було будь-який набір: лідер відмічав тільки присутніх, і його група
   * показувала 100% відвідуваності, тоді як сумлінна — 50%.
   *
   * Перевіряємо проти списку самого користувача: хто бачить усю групу, той
   * відповідає за всю групу, а хто бачить одну людину — лише за неї.
   *
   * Старі зустрічі під правило не підпадають. Інакше лідер, який прийшов
   * виправити одну відмітку за жовтень, не зміг би зберегти, поки не відтворить
   * з пам'яті всю зустріч двомісячної давнини — те саме вгадування, якого ми
   * й позбуваємось.
   */
  private assertComplete(
    gathering: Gathering,
    roster: RosterEntry[],
    marks: MarkAttendanceDto['marks'],
  ): void {
    if (!requiresFullMarking(gathering)) return;

    const submitted = new Map(marks.map(({ personId, status }) => [personId, status]));
    const missing = roster.filter(
      (entry) => (submitted.get(entry.id) ?? entry.status) === null,
    ).length;

    if (missing > 0) {
      throw new BadRequestException(
        missing === 1
          ? 'Одну людину не відмічено. На домашній групі треба відмітити всіх'
          : `Не відмічено людей: ${missing}. На домашній групі треба відмітити всіх`,
      );
    }
  }

  /** Область зібрання — рівно одне посилання або жодного. */
  private assertSingleScope(dto: CreateGatheringDto): Partial<Record<Scope, string>> {
    const chosen = SCOPE_KEYS.filter((key) => dto[key] !== undefined);

    if (chosen.length > 1) {
      throw new BadRequestException(
        'Зібрання належить одній області: спільноті, групі, служінню або навчанню',
      );
    }

    return chosen.length === 0 ? {} : { [chosen[0]]: dto[chosen[0]] as string };
  }

  /**
   * Створювати зібрання можна в своїй області. Загальноцерковне — лише адмін:
   * воно зʼявиться в календарі всієї церкви.
   */
  private assertMayManage(scope: Partial<Record<Scope, string>>, viewer: Viewer): void {
    if (isAdmin(viewer)) return;

    const [key] = Object.keys(scope) as Scope[];

    if (key === undefined) {
      throw new ForbiddenException('Загальноцерковне зібрання створює адміністратор');
    }

    const owns = viewer.scopes.some((area) => area[key] === scope[key]);

    if (!owns) throw new ForbiddenException('Ця область вам не довірена');
  }

  private scopeOf(gathering: Gathering): { key: Scope; id: string } | null {
    for (const key of SCOPE_KEYS) {
      const id = gathering[key];

      if (id !== null) return { key, id };
    }

    return null;
  }

  /** Хто вважається учасником області зібрання на її дату. */
  private membersOf({ key, id }: { key: Scope; id: string }, on: Date): Prisma.PersonWhereInput {
    switch (key) {
      case 'communityId':
        return { communities: { some: { id } } };

      case 'homeGroupId':
        // Склад групи беремо на дату зустрічі, а не на сьогодні. Кого привели
        // пізніше — той цієї зустрічі не пропускав, тож і відмічати його на ній
        // нічого: інакше кожен новачок одразу отримує чергу вигаданих пропусків.
        return {
          homeGroupId: id,
          OR: [{ homeGroupJoinedAt: null }, { homeGroupJoinedAt: { lte: dayOf(on) } }],
        };

      case 'trainingId':
        return { trainings: { some: { id } } };

      case 'ministryId':
        return { ministryAssignments: { some: { ministryId: id, until: null } } };
    }
  }

  /** Дати серії. Місячний крок тримається того самого числа, тижневий — того самого дня. */
  private occurrenceDates(first: Date, repeat: RepeatMode | undefined, count: number): Date[] {
    if (repeat === undefined) return [first];

    return Array.from({ length: count }, (_, index) => {
      const date = new Date(first);

      if (repeat === 'monthly') date.setMonth(date.getMonth() + index);
      else date.setDate(date.getDate() + index * (repeat === 'weekly' ? 7 : 14));

      return date;
    });
  }
}

type Scope = (typeof SCOPE_KEYS)[number];

export type Gathering = Prisma.GatheringGetPayload<{ include: typeof GATHERING_INCLUDE }> & {
  /** Скільки людей було. Рахується окремо від загальної кількості відміток. */
  presentCount?: number;
  /** Чи треба відмітити всіх, перш ніж зберегти. Рахує сервер — дата правила одна. */
  requiresFullMarking?: boolean;
};

export type AttendanceEntry = {
  id: string;
  firstName: string;
  lastName: string | null;
  status: 'PRESENT' | 'ABSENT';
};

export type RosterEntry = {
  id: string;
  firstName: string;
  lastName: string | null;
  status: 'PRESENT' | 'ABSENT' | null;
};
