import type { Viewer } from '@/api/access/visibility';
import { Role, type PrismaService } from '@/infra/prisma/prisma.service';

import { HomeGroupWeekService } from './home-group-week.service';

const ADMIN: Viewer = { id: 'u', personId: null, roles: [Role.SUPERADMIN], scopes: [] };
const NOW = new Date('2026-12-05T12:00:00.000Z');

describe('HomeGroupWeekService', () => {
  const findMany = jest.fn();
  const service = new HomeGroupWeekService({
    attendance: { findMany },
  } as unknown as PrismaService);

  const visit = (personId: string, startsAt: string, homeGroupId: string) => ({
    personId,
    gathering: { startsAt: new Date(startsAt), homeGroupId },
  });

  beforeEach(() => jest.resetAllMocks());

  it('counts a person who went to two groups once', async () => {
    // Середа в сусідів, пʼятниця у себе: церкву ця людина відвідала один раз, і
    // показник «скільки людей було на групах» не має рости від гостювання.
    findMany.mockResolvedValue([
      visit('p1', '2026-12-02T19:00:00.000Z', 'g-egor'),
      visit('p1', '2026-12-04T19:00:00.000Z', 'g-tonya'),
      visit('p2', '2026-12-04T19:00:00.000Z', 'g-tonya'),
    ]);

    await expect(service.of(ADMIN, NOW)).resolves.toEqual({
      from: '2026-11-30',
      to: '2026-12-06',
      people: 2,
      inSeveralGroups: 1,
      groups: 2,
    });
  });

  it('counts someone who was only at another group', async () => {
    findMany.mockResolvedValue([visit('p1', '2026-12-02T19:00:00.000Z', 'g-egor')]);

    await expect(service.of(ADMIN, NOW)).resolves.toMatchObject({
      people: 1,
      inSeveralGroups: 0,
    });
  });

  it('falls back to the last week that had meetings', async () => {
    // Поточний тиждень, поки зустрічі ще попереду, показував би нуль — і це
    // читалося б як провал, а не як «середа ще не настала».
    findMany.mockResolvedValue([visit('p1', '2026-11-20T19:00:00.000Z', 'g-tonya')]);

    await expect(service.of(ADMIN, NOW)).resolves.toMatchObject({
      from: '2026-11-16',
      to: '2026-11-22',
      people: 1,
    });
  });

  it('says nothing when there were no meetings at all', async () => {
    findMany.mockResolvedValue([]);

    await expect(service.of(ADMIN, NOW)).resolves.toBeNull();
  });
});
