import { Injectable } from '@nestjs/common';

import { AttendanceStatus } from '@generated/prisma/client';
import { narrow, visibilityFor, type Viewer } from '@/api/access/visibility';
import { weekOf } from '@/api/home-group/attendance-grid.service';
import { PrismaService } from '@/infra/prisma/prisma.service';

/** Як далеко назад шукаємо тиждень, у якому взагалі щось було. */
const LOOKBACK_WEEKS = 8;

/**
 * Скільки людей було на домашніх групах за тиждень.
 *
 * Рахуємо людей, а не відмітки. Це не те саме: той, хто сходив і до себе, і до
 * сусідів, лишив дві відмітки, але церкву він відвідав один раз, і в цифрі
 * «скільки людей було на групах» має стояти одиницею. Інакше показник росте від
 * того, що люди ходять одне до одного в гості, і виглядає як зростання.
 *
 * Окремим рядком — скільки з них були більш ніж в одній групі. Це не похибка,
 * яку ховають, а власний факт: такі люди тримають групи звʼязаними між собою.
 */
@Injectable()
export class HomeGroupWeekService {
  constructor(private readonly prismaService: PrismaService) {}

  public async of(viewer: Viewer, now = new Date()): Promise<HomeGroupWeek | null> {
    const from = new Date(`${weekOf(now)}T00:00:00.000Z`);

    from.setUTCDate(from.getUTCDate() - 7 * LOOKBACK_WEEKS);

    const visits = await this.prismaService.attendance.findMany({
      where: {
        status: AttendanceStatus.PRESENT,
        gathering: { homeGroupId: { not: null }, startsAt: { gte: from } },
        person: narrow({}, visibilityFor(viewer).rows),
      },
      select: {
        personId: true,
        gathering: { select: { startsAt: true, homeGroupId: true } },
      },
    });

    if (visits.length === 0) return null;

    // Останній тиждень, у якому щось було: сьогоднішній, поки зустрічі ще не
    // відбулися, показував би нуль і виглядав би як провал.
    const weeks = new Map<string, Map<string, Set<string>>>();

    for (const { personId, gathering } of visits) {
      const week = weekOf(gathering.startsAt);
      const people = weeks.get(week) ?? new Map<string, Set<string>>();
      const groups = people.get(personId) ?? new Set<string>();

      if (gathering.homeGroupId !== null) groups.add(gathering.homeGroupId);

      people.set(personId, groups);
      weeks.set(week, people);
    }

    const [week] = [...weeks.keys()].sort().reverse();
    const people = weeks.get(week);

    if (week === undefined || people === undefined) return null;

    const ends = new Date(`${week}T00:00:00.000Z`);

    ends.setUTCDate(ends.getUTCDate() + 6);

    return {
      from: week,
      to: ends.toISOString().slice(0, 10),
      people: people.size,
      inSeveralGroups: [...people.values()].filter((groups) => groups.size > 1).length,
      groups: new Set([...people.values()].flatMap((groups) => [...groups])).size,
    };
  }
}

export type HomeGroupWeek = {
  /** Понеділок і неділя того тижня. */
  from: string;
  to: string;
  /** Людей, а не відміток: хто був у двох групах, порахований один раз. */
  people: number;
  inSeveralGroups: number;
  /** Скільки груп того тижня зустрічалося — щоб цифра вище мала масштаб. */
  groups: number;
};
