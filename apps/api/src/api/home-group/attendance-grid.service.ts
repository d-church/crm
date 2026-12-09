import { Injectable, NotFoundException } from '@nestjs/common';

import { AttendanceStatus, PersonGender, Prisma } from '@generated/prisma/client';
import { narrow, visibilityFor, type Viewer } from '@/api/access/visibility';
import { FULL_MARKING_SINCE } from '@/api/gathering/full-marking';
import { PrismaService } from '@/infra/prisma/prisma.service';

import { signalFor, type AttendanceSignal } from './attendance-signals';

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
 * `ELSEWHERE` — людина того тижня була в іншій домашній групі, а в своїй ні.
 * Головна користь не тій групі, що прийняла гостя, а тій, з якої він прийшов:
 * без цього стану лідер бачив би порожнечу й думав, що втрачає людину.
 *
 * `BOTH` — була і в своїй, і в чужій. Для своєї групи це звичайна присутність і
 * рахується як присутність; окремий стан потрібен, щоб друга група не зникала
 * з очей: людина, яка ходить у дві, — це не те саме, що людина, яка ходить в одну.
 */
export const CellState = {
  PRESENT: 'PRESENT',
  BOTH: 'BOTH',
  ABSENT: 'ABSENT',
  ELSEWHERE: 'ELSEWHERE',
  NOT_YET: 'NOT_YET',
  UNMARKED: 'UNMARKED',
} as const;

export type CellState = (typeof CellState)[keyof typeof CellState];

/** Чи рахується клітинка як «був» — у чисельнику відсотка. */
export const isPresent = (state: CellState): boolean =>
  state === CellState.PRESENT || state === CellState.BOTH;

/**
 * Понеділок того тижня, якому належить дата, в UTC.
 *
 * Чужі візити зіставляємо по тижню, а не по дню: групи зустрічаються в різні
 * дні — одні в пʼятницю, інші в середу. По дню учасниця пʼятничної групи, яка в
 * середу сходила до сусідів, виглядала б так, ніби просто не прийшла.
 */
export const weekOf = (date: Date): string => {
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

  // getUTCDay вважає неділю нулем, а тиждень у нас починається з понеділка.
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));

  return monday.toISOString().slice(0, 10);
};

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
          // Стать потрібна сигналам: «не була» чи «не був» — мову не обійти.
          // У відповідь вона не йде, сітці вона ні до чого.
          gender: true,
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
      return { homeGroup, gatherings: ordered, rows: [], attention: [], summary: EMPTY_SUMMARY };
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

    const tally = people.map(({ homeGroupJoinedAt, homeGroupId: memberOf, ...person }) => {
      // Дата входу стосується тієї групи, в якій людина числиться. Для лідера,
      // який у цій групі не учасник, вона нічого про цю сітку не каже.
      const joinedAt = memberOf === homeGroupId ? homeGroupJoinedAt : null;
      const cells = ordered.map((gathering) =>
        this.cellFor({ gathering, person, homeGroupJoinedAt: joinedAt, byCell, elsewhere }),
      );

      // У знаменник ідуть лише зустрічі, де людина справді могла бути й ми це
      // знаємо. Гостювання замість своєї групи не пропуск: людина була в церкві,
      // просто не тут, тож воно не псує відсоток ні вгору, ні вниз.
      const counted = cells.filter(
        ({ state }) => isPresent(state) || state === CellState.ABSENT,
      ).length;

      return {
        person,
        joinedAt,
        isMember: memberOf === homeGroupId,
        cells,
        present: cells.filter(({ state }) => isPresent(state)).length,
        counted,
      };
    });

    // Сигнали рахуємо лише по учасниках: лідер у сітці є, але «лідер не був
    // двічі поспіль» — не той рядок, який комусь треба бачити в огляді.
    const attention = tally
      .filter(({ isMember }) => isMember)
      .map((row) => {
        const signal = signalFor(row, ordered);

        return signal === null ? null : { person: strip(row.person), signal };
      })
      .filter((entry): entry is AttendanceAttention => entry !== null);

    return {
      homeGroup,
      gatherings: ordered,
      rows: tally.map(({ person, ...rest }) => ({ person: strip(person), ...rest })),
      attention,
      summary: summaryOf(tally, ordered.length),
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
    elsewhere: Map<string, string[]>;
  }): AttendanceCell {
    const day = gathering.startsAt.toISOString().slice(0, 10);

    if (homeGroupJoinedAt !== null && day < homeGroupJoinedAt.toISOString().slice(0, 10)) {
      return { state: CellState.NOT_YET, groups: [] };
    }

    const mark = byCell.get(`${gathering.id}:${person.id}`);
    const groups = elsewhere.get(`${weekOf(gathering.startsAt)}:${person.id}`) ?? [];

    if (mark === AttendanceStatus.PRESENT) {
      return { state: groups.length > 0 ? CellState.BOTH : CellState.PRESENT, groups };
    }

    if (groups.length > 0) return { state: CellState.ELSEWHERE, groups };

    return {
      state: mark === AttendanceStatus.ABSENT ? CellState.ABSENT : CellState.UNMARKED,
      groups: [],
    };
  }

  /**
   * Де ще ці люди були того тижня — назвами груп.
   *
   * Ключ — тиждень і людина, а не день: групи зустрічаються в різні дні, і по
   * дню візит до сусідів у середу просто не знайшовся б для пʼятничної сітки.
   * Групи, що зустрічаються двічі на тиждень, тут поки не трапляються; якби
   * трапились, один візит підсвітився б на обох їхніх зустрічах того тижня.
   */
  private async elsewhereOn(
    gatherings: { startsAt: Date }[],
    personIds: string[],
    homeGroupId: string,
  ): Promise<Map<string, string[]>> {
    const weeks = gatherings.map(({ startsAt }) => weekOf(startsAt)).sort();
    const last = new Date(`${weeks[weeks.length - 1]}T00:00:00.000Z`);

    last.setUTCDate(last.getUTCDate() + 7);

    const span: Prisma.AttendanceWhereInput = {
      personId: { in: personIds },
      status: AttendanceStatus.PRESENT,
      gathering: {
        homeGroupId: { not: homeGroupId },
        startsAt: { gte: new Date(`${weeks[0]}T00:00:00.000Z`), lt: last },
      },
    };

    const visits = await this.prismaService.attendance.findMany({
      where: span,
      select: {
        personId: true,
        gathering: { select: { startsAt: true, homeGroup: { select: { name: true } } } },
      },
    });

    const byWeek = new Map<string, string[]>();

    for (const { personId, gathering } of visits) {
      const key = `${weekOf(gathering.startsAt)}:${personId}`;
      const names = byWeek.get(key) ?? [];
      const name = gathering.homeGroup?.name;

      // Одну й ту саму групу двічі за тиждень не повторюємо.
      if (name !== undefined && !names.includes(name)) byWeek.set(key, [...names, name]);
    }

    return byWeek;
  }
}

/** Стать лишається всередині сервісу: вона потрібна сигналам, а не сітці. */
const strip = ({ id, firstName, lastName }: PersonRow): AttendanceGridRow['person'] => ({
  id,
  firstName,
  lastName,
});

const EMPTY_SUMMARY: AttendanceSummary = { averagePresent: 0, people: 0, present: 0, counted: 0 };

/**
 * Три числа над сіткою.
 *
 * Рахуємо по учасниках: лідер у сітці є, але в «приходить у середньому» він не
 * йде — інакше група з одного учасника й лідера виглядала б удвічі більшою.
 */
const summaryOf = (rows: InnerRow[], gatheringCount: number): AttendanceSummary => {
  const members = rows.filter(({ isMember }) => isMember);
  const present = members.reduce((sum, row) => sum + row.present, 0);

  return {
    averagePresent: gatheringCount === 0 ? 0 : Math.round(present / gatheringCount),
    people: members.length,
    present,
    counted: members.reduce((sum, row) => sum + row.counted, 0),
  };
};

type PersonRow = {
  id: string;
  firstName: string;
  lastName: string | null;
  gender: PersonGender | null;
};

type InnerRow = Omit<AttendanceGridRow, 'person'> & { person: PersonRow };

/** Клітинка знає не лише стан: для чужих груп вона несе і їхні назви. */
export type AttendanceCell = { state: CellState; groups: string[] };

export type AttendanceGridRow = {
  person: { id: string; firstName: string; lastName: string | null };
  joinedAt: Date | null;
  /** Лідер зазвичай не числиться учасником своєї групи, але в сітці він є. */
  isMember: boolean;
  cells: AttendanceCell[];
  /** Скільки разів був. */
  present: number;
  /** З кількох зустрічей це рахується — гостювання й «ще не в групі» сюди не йдуть. */
  counted: number;
};

/** Хто потребує уваги й чому — одним рядком, готовим до показу. */
export type AttendanceAttention = {
  person: AttendanceGridRow['person'];
  signal: AttendanceSignal;
};

export type AttendanceSummary = {
  /** Скільки людей приходить у середньому на зустріч. */
  averagePresent: number;
  /** З кількох: склад групи без лідера. */
  people: number;
  /** Відміток «був» і скільки клітинок узагалі рахується. */
  present: number;
  counted: number;
};

export type AttendanceGrid = {
  homeGroup: { id: string; name: string };
  /** `backfilled` — зустріч старого періоду: частина «не був» там дописана. */
  gatherings: { id: string; startsAt: Date; backfilled: boolean }[];
  rows: AttendanceGridRow[];
  attention: AttendanceAttention[];
  summary: AttendanceSummary;
};
