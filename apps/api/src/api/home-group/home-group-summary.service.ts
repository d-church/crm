import { Injectable } from '@nestjs/common';

import { AttendanceStatus, Prisma } from '@generated/prisma/client';
import { narrow, visibilityFor, type Viewer } from '@/api/access/visibility';
import { PrismaService } from '@/infra/prisma/prisma.service';

/** За який період рахуємо середнє й шукаємо недороблене. */
const WINDOW_DAYS = 70;

/** Скільки днів зустріч вважається «щойно була» — тобто її ще очікувано відмітять. */
const FRESH_DAYS = 3;

/**
 * Зведення по групах для того, хто за ними наглядає.
 *
 * Керівник відкриває це не щоб помилуватися відсотками, а щоб побачити, де
 * треба втрутитися. Тому попереду йде не найбільша група й не найкраща, а та,
 * де зустріч пройшла й лишилася невідміченою: це єдиний рядок, з яким він
 * справді щось зробить сьогодні.
 *
 * Сітку по людях сюди не тягнемо. Вона важить десятки кілобайтів на групу, а
 * керівнику з телефона потрібні три числа й одне ім'я.
 */
@Injectable()
export class HomeGroupSummaryService {
  constructor(private readonly prismaService: PrismaService) {}

  public async of(viewer: Viewer, now = new Date()): Promise<HomeGroupSummary[]> {
    const groups = await this.prismaService.homeGroup.findMany({
      where: this.visibleGroups(viewer),
      select: {
        id: true,
        name: true,
        leader: { select: { firstName: true, lastName: true } },
        _count: { select: { people: true } },
      },
      orderBy: { name: 'asc' },
    });

    if (groups.length === 0) return [];

    const since = new Date(now);

    since.setUTCDate(since.getUTCDate() - WINDOW_DAYS);

    const gatherings = await this.prismaService.gathering.findMany({
      where: {
        homeGroupId: { in: groups.map(({ id }) => id) },
        startsAt: { gte: since, lte: now },
      },
      select: {
        id: true,
        homeGroupId: true,
        startsAt: true,
        _count: { select: { attendances: true } },
        attendances: { where: { status: AttendanceStatus.PRESENT }, select: { personId: true } },
      },
      orderBy: { startsAt: 'desc' },
    });

    const byGroup = new Map<string, typeof gatherings>();

    for (const gathering of gatherings) {
      // homeGroupId не може бути порожнім: ми самі ним і фільтрували.
      const key = gathering.homeGroupId as string;

      byGroup.set(key, [...(byGroup.get(key) ?? []), gathering]);
    }

    return groups
      .map((group) => this.summarize(group, byGroup.get(group.id) ?? [], now))
      .sort(byUrgency);
  }

  /**
   * Групи, до яких користувачу є діло.
   *
   * Міркуємо через людей, а не через області: той, хто бачить учасників групи,
   * відповідає за групу. Інакше довелося б вести другий, окремий список правил
   * видимості саме для груп — і одного дня вони розійшлися б.
   */
  private visibleGroups(viewer: Viewer): Prisma.HomeGroupWhereInput {
    const { rows } = visibilityFor(viewer);

    if (rows === undefined) return {};

    return {
      OR: [
        { people: { some: narrow({}, rows) } },
        // Лідер зазвичай не числиться учасником власної групи.
        ...(viewer.personId === null ? [] : [{ leaderId: viewer.personId }]),
      ],
    };
  }

  private summarize(
    group: {
      id: string;
      name: string;
      leader: { firstName: string; lastName: string | null } | null;
      _count: { people: number };
    },
    gatherings: {
      id: string;
      startsAt: Date;
      _count: { attendances: number };
      attendances: { personId: string }[];
    }[],
    now: Date,
  ): HomeGroupSummary {
    const marked = gatherings.filter(({ _count }) => _count.attendances > 0);
    const present = marked.reduce((total, { attendances }) => total + attendances.length, 0);
    const [last] = gatherings;

    const pending = gatherings.filter(
      ({ _count, startsAt }) => _count.attendances === 0 && !isFresh(startsAt, now),
    );

    return {
      id: group.id,
      name: group.name,
      leaderName: group.leader === null ? null : fullName(group.leader),
      people: group._count.people,
      averagePresent: marked.length === 0 ? null : round(present / marked.length),
      /** Скільки зустрічей за період уже відмічено — щоб середнє мало вагу. */
      markedGatherings: marked.length,
      /** Прострочені: зустріч пройшла, минуло більше ніж кілька днів, відміток немає. */
      pendingGatherings: pending.length,
      lastGathering:
        last === undefined
          ? null
          : {
              id: last.id,
              startsAt: last.startsAt,
              marked: last._count.attendances > 0,
              present: last.attendances.length,
            },
    };
  }
}

/**
 * Невідмічені — зверху, і серед них свіжіші першими.
 *
 * Далі ті, де взагалі давно не було зустрічей: група, яка зникла з радарів, —
 * теж привід зателефонувати, просто менш терміновий, ніж забута відмітка.
 */
const byUrgency = (left: HomeGroupSummary, right: HomeGroupSummary): number => {
  if (left.pendingGatherings !== right.pendingGatherings) {
    return right.pendingGatherings - left.pendingGatherings;
  }

  const leftAt = left.lastGathering?.startsAt.getTime() ?? 0;
  const rightAt = right.lastGathering?.startsAt.getTime() ?? 0;

  if (leftAt !== rightAt) return leftAt - rightAt;

  return left.name.localeCompare(right.name, 'uk');
};

/**
 * Зустріч щойно пройшла — лідер ще має час її відмітити.
 *
 * Без цієї поблажки кожна п'ятнична група світилася б керівнику червоним уже в
 * суботу зранку, і сигнал перестав би щось означати.
 */
const isFresh = (startsAt: Date, now: Date): boolean =>
  now.getTime() - startsAt.getTime() < FRESH_DAYS * 24 * 60 * 60 * 1000;

const fullName = ({
  firstName,
  lastName,
}: {
  firstName: string;
  lastName: string | null;
}): string => (lastName === null ? firstName : `${firstName} ${lastName}`);

const round = (value: number): number => Math.round(value * 10) / 10;

export type HomeGroupSummary = {
  id: string;
  name: string;
  leaderName: string | null;
  people: number;
  averagePresent: number | null;
  markedGatherings: number;
  pendingGatherings: number;
  lastGathering: { id: string; startsAt: Date; marked: boolean; present: number } | null;
};
