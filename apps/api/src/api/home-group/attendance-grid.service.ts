import { Injectable, NotFoundException } from '@nestjs/common';

import { AttendanceStatus, Prisma } from '@generated/prisma/client';
import { narrow, visibilityFor, type Viewer } from '@/api/access/visibility';
import { FULL_MARKING_SINCE } from '@/api/gathering/full-marking';
import { PrismaService } from '@/infra/prisma/prisma.service';

/** Скільки останніх зустрічей показуємо за замовчуванням. */
const DEFAULT_DEPTH = 8;
const MAX_DEPTH = 24;

/**
 * Стан однієї клітинки.
 *
 * `NOT_YET` і `UNMARKED` виглядають однаково порожніми, але означають різне, і
 * плутати їх не можна. Перше — людини тоді ще не було в групі, це не її пропуск
 * і він не рахується. Друге — лідер не відмітив; з переходом на повне відмічання
 * такі клітинки лишилися тільки в минулому.
 *
 * `ELSEWHERE` — людина того дня була в іншій домашній групі. Головна користь не
 * тій групі, що прийняла гостя, а тій, з якої він прийшов: без цього стану лідер
 * бачив би порожнечу й думав, що втрачає людину.
 */
export const CellState = {
  PRESENT: 'PRESENT',
  ABSENT: 'ABSENT',
  ELSEWHERE: 'ELSEWHERE',
  NOT_YET: 'NOT_YET',
  UNMARKED: 'UNMARKED',
} as const;

export type CellState = (typeof CellState)[keyof typeof CellState];

@Injectable()
export class AttendanceGridService {
  constructor(private readonly prismaService: PrismaService) {}

  /**
   * Відвідуваність групи сіткою: люди по рядках, зустрічі по стовпцях.
   *
   * Люди ріжуться видимістю так само, як усюди: хто бачить лише частину групи,
   * той бачить лише свої рядки.
   */
  public async of(homeGroupId: string, viewer: Viewer, depth?: number): Promise<AttendanceGrid> {
    const found = await this.prismaService.homeGroup.findUnique({
      where: { id: homeGroupId },
      select: { id: true, name: true, leaderId: true },
    });

    if (!found) throw new NotFoundException('Home group not found');

    const { leaderId, ...homeGroup } = found;

    const take = Math.min(Math.max(depth ?? DEFAULT_DEPTH, 1), MAX_DEPTH);
    const { rows } = visibilityFor(viewer);

    const [gatherings, people] = await Promise.all([
      this.prismaService.gathering.findMany({
        where: { homeGroupId },
        select: { id: true, startsAt: true },
        orderBy: { startsAt: 'desc' },
        take,
      }),
      this.prismaService.person.findMany({
        // Лідер здебільшого не числиться учасником власної групи, але на
        // зустрічах він є, і з переходом на повне відмічання його відмічають
        // щоразу. Без нього сітка ховала б частину справжніх відміток.
        //
        // Його рядок додаємо повз видимість людей — не розширюючи її: імʼя
        // лідера й так віддається кожному, хто може відкрити цю групу.
        where: {
          OR: [narrow({ homeGroupId }, rows), ...(leaderId === null ? [] : [{ id: leaderId }])],
        },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          homeGroupId: true,
          homeGroupJoinedAt: true,
        },
        orderBy: [{ lastName: { sort: 'asc', nulls: 'last' } }, { firstName: 'asc' }],
      }),
    ]);

    // Зустрічі до переходу на повне відмічання підписуємо окремо: там частина
    // «не був» дописана міграцією, а не поставлена лідером, і видавати їх за
    // однаково надійні було б нечесно.
    const ordered = [...gatherings]
      .reverse()
      .map((gathering) => ({ ...gathering, backfilled: gathering.startsAt < FULL_MARKING_SINCE }));

    if (ordered.length === 0 || people.length === 0) {
      return { homeGroup, gatherings: ordered, rows: [] };
    }

    const [marks, elsewhere] = await Promise.all([
      this.prismaService.attendance.findMany({
        where: { gatheringId: { in: ordered.map(({ id }) => id) } },
        select: { gatheringId: true, personId: true, status: true },
      }),
      this.elsewhereOn(
        ordered,
        people.map(({ id }) => id),
        homeGroupId,
      ),
    ]);

    const byCell = new Map(marks.map((m) => [`${m.gatheringId}:${m.personId}`, m.status]));

    return {
      homeGroup,
      gatherings: ordered,
      rows: people.map(({ homeGroupJoinedAt, homeGroupId: memberOf, ...person }) => {
        // Дата входу стосується тієї групи, в якій людина числиться. Для лідера,
        // який у цій групі не учасник, вона нічого про цю сітку не каже.
        const joinedAt = memberOf === homeGroupId ? homeGroupJoinedAt : null;
        const cells = ordered.map((gathering) =>
          this.cellFor({ gathering, person, homeGroupJoinedAt: joinedAt, byCell, elsewhere }),
        );

        // У знаменник ідуть лише зустрічі, де людина справді могла бути й ми це
        // знаємо. Гостювання в іншій групі не пропуск: людина була в церкві,
        // просто не тут, тож воно не псує відсоток ні вгору, ні вниз.
        const counted = cells.filter(
          (cell) => cell === CellState.PRESENT || cell === CellState.ABSENT,
        ).length;

        return {
          person,
          joinedAt,
          isMember: memberOf === homeGroupId,
          cells,
          present: cells.filter((cell) => cell === CellState.PRESENT).length,
          counted,
        };
      }),
    };
  }

  private cellFor({
    gathering,
    person,
    homeGroupJoinedAt,
    byCell,
    elsewhere,
  }: {
    gathering: { id: string; startsAt: Date };
    person: { id: string };
    homeGroupJoinedAt: Date | null;
    byCell: Map<string, AttendanceStatus>;
    elsewhere: Set<string>;
  }): CellState {
    const day = gathering.startsAt.toISOString().slice(0, 10);

    if (homeGroupJoinedAt !== null && day < homeGroupJoinedAt.toISOString().slice(0, 10)) {
      return CellState.NOT_YET;
    }

    const mark = byCell.get(`${gathering.id}:${person.id}`);

    if (mark === AttendanceStatus.PRESENT) return CellState.PRESENT;
    if (elsewhere.has(`${day}:${person.id}`)) return CellState.ELSEWHERE;

    return mark === AttendanceStatus.ABSENT ? CellState.ABSENT : CellState.UNMARKED;
  }

  /**
   * Хто з цих людей був того ж дня в чужій домашній групі. Ключ — день і людина:
   * зустрічі різних груп збігаються датою, а не часом.
   */
  private async elsewhereOn(
    gatherings: { startsAt: Date }[],
    personIds: string[],
    homeGroupId: string,
  ): Promise<Set<string>> {
    const days = gatherings.map(({ startsAt }) => startsAt.toISOString().slice(0, 10));
    const span: Prisma.AttendanceWhereInput = {
      personId: { in: personIds },
      status: AttendanceStatus.PRESENT,
      gathering: {
        homeGroupId: { not: homeGroupId },
        startsAt: {
          gte: new Date(`${days[0]}T00:00:00.000Z`),
          lt: new Date(`${days[days.length - 1]}T23:59:59.999Z`),
        },
      },
    };

    const visits = await this.prismaService.attendance.findMany({
      where: span,
      select: { personId: true, gathering: { select: { startsAt: true } } },
    });

    return new Set(
      visits.map(
        ({ personId, gathering }) => `${gathering.startsAt.toISOString().slice(0, 10)}:${personId}`,
      ),
    );
  }
}

export type AttendanceGridRow = {
  person: { id: string; firstName: string; lastName: string | null };
  joinedAt: Date | null;
  /** Лідер зазвичай не числиться учасником своєї групи, але в сітці він є. */
  isMember: boolean;
  cells: CellState[];
  /** Скільки разів був. */
  present: number;
  /** З кількох зустрічей це рахується — гостювання й «ще не в групі» сюди не йдуть. */
  counted: number;
};

export type AttendanceGrid = {
  homeGroup: { id: string; name: string };
  /** `backfilled` — зустріч старого періоду: частина «не був» там дописана. */
  gatherings: { id: string; startsAt: Date; backfilled: boolean }[];
  rows: AttendanceGridRow[];
};
