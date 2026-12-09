import type { AttendanceGridService } from '@/api/home-group/attendance-grid.service';
import { SignalKind } from '@/api/home-group/attendance-signals';
import type { Viewer } from '@/api/access/visibility';
import { Role, type PrismaService } from '@/infra/prisma/prisma.service';

import { OverviewService } from './overview.service';

const scope = (homeGroupId: string | null) => ({
  communityId: null,
  homeGroupId,
  ministryId: null,
  trainingId: null,
});

const LEADER: Viewer = {
  id: 'u',
  personId: 'leader-person',
  roles: [Role.LEADER],
  scopes: [scope('group-1')],
};

describe('OverviewService needsAttention', () => {
  const personFindMany = jest.fn();
  const of = jest.fn();

  const service = new OverviewService(
    {
      person: { findMany: personFindMany, count: jest.fn().mockResolvedValue(0) },
      personCare: { findMany: jest.fn().mockResolvedValue([]) },
      personStep: { findMany: jest.fn().mockResolvedValue([]) },
      homeGroup: { findUnique: jest.fn().mockResolvedValue({ name: 'Група' }) },
    } as unknown as PrismaService,
    { of } as unknown as AttendanceGridService,
  );

  const missing = (id: string, text: string) => ({
    person: { id, firstName: 'Марта', lastName: 'Залізняк' },
    signal: { kind: SignalKind.IN_A_ROW, text },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    // Перший виклик — позначені вручну, другий — дні народження.
    personFindMany.mockResolvedValue([]);
    of.mockResolvedValue({ attention: [] });
  });

  it('brings misses into the list even when nobody was flagged by hand', async () => {
    of.mockResolvedValue({ attention: [missing('p1', 'не була 3 зустрічі поспіль')] });

    const { needsAttention } = await service.forViewer(LEADER);

    expect(needsAttention).toEqual([
      { id: 'p1', firstName: 'Марта', lastName: 'Залізняк', reason: 'не була 3 зустрічі поспіль' },
    ]);
  });

  it('keeps the hand-written flag and does not repeat the person', async () => {
    // Прапорець поставила людина, підрахунок — машина; дублювати рядок не можна,
    // а лишати треба той, за яким стоїть чиєсь рішення.
    personFindMany.mockResolvedValueOnce([{ id: 'p1', firstName: 'Марта', lastName: null }]);
    of.mockResolvedValue({ attention: [missing('p1', 'не була 3 зустрічі поспіль')] });

    const { needsAttention } = await service.forViewer(LEADER);

    expect(needsAttention).toEqual([
      { id: 'p1', firstName: 'Марта', lastName: null, reason: 'потребує уваги · позначив лідер' },
    ]);
  });

  it('asks the grid nothing when the viewer leads no group', async () => {
    const admin: Viewer = { ...LEADER, scopes: [scope(null)] };

    await expect(service.forViewer(admin)).resolves.toMatchObject({ needsAttention: [] });
    expect(of).not.toHaveBeenCalled();
  });
});
