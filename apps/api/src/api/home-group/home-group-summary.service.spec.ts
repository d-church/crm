import type { Viewer } from '@/api/access/visibility';
import { Role, type PrismaService } from '@/infra/prisma/prisma.service';

import { HomeGroupSummaryService } from './home-group-summary.service';

const ADMIN: Viewer = { id: 'u', personId: null, roles: [Role.SUPERADMIN], scopes: [] };
const LEADER: Viewer = {
  id: 'u2',
  personId: 'person-tonya',
  roles: [Role.LEADER],
  scopes: [{ communityId: null, homeGroupId: 'g1', ministryId: null, trainingId: null }],
};

const NOW = new Date('2026-12-10T12:00:00.000Z');

describe('HomeGroupSummaryService', () => {
  const groupFindMany = jest.fn();
  const gatheringFindMany = jest.fn();
  const service = new HomeGroupSummaryService({
    homeGroup: { findMany: groupFindMany },
    gathering: { findMany: gatheringFindMany },
  } as unknown as PrismaService);

  const group = (id: string, name: string, people = 6) => ({
    id,
    name,
    leader: { firstName: 'Тоня', lastName: 'Гаврищишин' },
    _count: { people },
  });

  const gathering = (
    id: string,
    homeGroupId: string,
    startsAt: string,
    present: number | null,
  ) => ({
    id,
    homeGroupId,
    startsAt: new Date(startsAt),
    // null означає «не відмічали»: жодного рядка відвідуваності немає.
    _count: { attendances: present === null ? 0 : 6 },
    attendances: Array.from({ length: present ?? 0 }, (_, index) => ({ personId: `p${index}` })),
  });

  beforeEach(() => jest.resetAllMocks());

  it('puts a group with an unmarked gathering first', async () => {
    // Саме з цим рядком керівник щось зробить сьогодні, тож він і має бути
    // зверху — попри те, що група менша й «гірша» за інші.
    groupFindMany.mockResolvedValue([group('g1', 'Альфа'), group('g2', 'Бета')]);
    gatheringFindMany.mockResolvedValue([
      gathering('x1', 'g1', '2026-12-09T19:00:00.000Z', 5),
      gathering('x2', 'g2', '2026-12-01T19:00:00.000Z', null),
    ]);

    const summary = await service.of(ADMIN, NOW);

    expect(summary.map(({ name }) => name)).toEqual(['Бета', 'Альфа']);
    expect(summary[0]).toMatchObject({ pendingGatherings: 1 });
  });

  it('does not nag about a gathering that just happened', async () => {
    // Пʼятнична група в суботу зранку ще не прострочена: лідер відмічає ввечері
    // або наступного дня, і червоний колір тут знецінив би сигнал.
    groupFindMany.mockResolvedValue([group('g1', 'Альфа')]);
    gatheringFindMany.mockResolvedValue([gathering('x1', 'g1', '2026-12-09T19:00:00.000Z', null)]);

    await expect(service.of(ADMIN, NOW)).resolves.toMatchObject([{ pendingGatherings: 0 }]);
  });

  it('averages only over marked gatherings', async () => {
    // Невідмічена зустріч — це не «прийшло нуль». Якби вона потрапила в
    // знаменник, забудькуватий лідер виглядав би як лідер порожньої групи.
    groupFindMany.mockResolvedValue([group('g1', 'Альфа')]);
    gatheringFindMany.mockResolvedValue([
      gathering('x1', 'g1', '2026-11-20T19:00:00.000Z', 6),
      gathering('x2', 'g1', '2026-11-27T19:00:00.000Z', 4),
      gathering('x3', 'g1', '2026-12-04T19:00:00.000Z', null),
    ]);

    await expect(service.of(ADMIN, NOW)).resolves.toMatchObject([
      { averagePresent: 5, markedGatherings: 2, pendingGatherings: 1 },
    ]);
  });

  it('reports a group that has not met at all', async () => {
    groupFindMany.mockResolvedValue([group('g1', 'Альфа')]);
    gatheringFindMany.mockResolvedValue([]);

    await expect(service.of(ADMIN, NOW)).resolves.toMatchObject([
      { averagePresent: null, lastGathering: null, pendingGatherings: 0 },
    ]);
  });

  it('shows the quietest group before the busy ones', async () => {
    // Коли ніде немає боргів, нагорі має бути та, де давно нічого не було.
    groupFindMany.mockResolvedValue([group('g1', 'Альфа'), group('g2', 'Бета')]);
    gatheringFindMany.mockResolvedValue([
      gathering('x1', 'g1', '2026-12-08T19:00:00.000Z', 5),
      gathering('x2', 'g2', '2026-10-20T19:00:00.000Z', 5),
    ]);

    const summary = await service.of(ADMIN, NOW);

    expect(summary.map(({ name }) => name)).toEqual(['Бета', 'Альфа']);
  });

  it('asks only for groups the viewer has people in', async () => {
    groupFindMany.mockResolvedValue([]);

    await service.of(LEADER, NOW);

    const [{ where }] = groupFindMany.mock.calls[0] as [{ where: { OR?: unknown[] } }];

    expect(where.OR).toHaveLength(2);
    expect(where.OR?.[1]).toEqual({ leaderId: 'person-tonya' });
  });

  it('asks for everything when the viewer sees everything', async () => {
    groupFindMany.mockResolvedValue([]);

    await service.of(ADMIN, NOW);

    expect(groupFindMany.mock.calls[0]).toMatchObject([{ where: {} }]);
  });

  it('skips the gathering query when there are no groups', async () => {
    groupFindMany.mockResolvedValue([]);

    await expect(service.of(ADMIN, NOW)).resolves.toEqual([]);
    expect(gatheringFindMany).not.toHaveBeenCalled();
  });
});
