import type { Viewer } from '@/api/access/visibility';
import { AttendanceStatus, Role, type PrismaService } from '@/infra/prisma/prisma.service';

import { AttendanceGridService, CellState } from './attendance-grid.service';

const GROUP = 'group-1';
const ADMIN: Viewer = { id: 'u', personId: null, roles: [Role.SUPERADMIN], scopes: [] };

const gatherings = [
  { id: 'g-oct', startsAt: new Date('2026-10-10T18:00:00.000Z') },
  { id: 'g-nov', startsAt: new Date('2026-11-20T18:00:00.000Z') },
  { id: 'g-dec', startsAt: new Date('2026-12-04T18:00:00.000Z') },
];

describe('AttendanceGridService', () => {
  const homeGroupFindUnique = jest.fn();
  const gatheringFindMany = jest.fn();
  const personFindMany = jest.fn();
  const attendanceFindMany = jest.fn();

  const service = new AttendanceGridService({
    homeGroup: { findUnique: homeGroupFindUnique },
    gathering: { findMany: gatheringFindMany },
    person: { findMany: personFindMany },
    attendance: { findMany: attendanceFindMany },
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    homeGroupFindUnique.mockResolvedValue({
      id: GROUP,
      name: 'Домашня група Тоні',
      leaderId: null,
    });
    // Сервіс читає зустрічі від найновішої й розвертає — повертаємо в тому ж порядку.
    gatheringFindMany.mockResolvedValue([...gatherings].reverse());
  });

  const states = (cells: { state: CellState }[]) => cells.map(({ state }) => state);

  const visit = (startsAt: string, name: string) => ({
    personId: 'p1',
    gathering: { startsAt: new Date(startsAt), homeGroup: { name } },
  });

  /** Відмітки на власних зустрічах, потім гостювання в чужих. */
  const marks = (own: unknown[], visits: unknown[] = []) => {
    attendanceFindMany.mockResolvedValueOnce(own).mockResolvedValueOnce(visits);
  };

  it('does not count meetings held before the person joined', async () => {
    personFindMany.mockResolvedValue([
      {
        id: 'p1',
        firstName: 'Марта',
        lastName: 'Залізняк',
        homeGroupId: GROUP,
        homeGroupJoinedAt: new Date('2026-11-18'),
      },
    ]);
    marks([
      { gatheringId: 'g-nov', personId: 'p1', status: AttendanceStatus.ABSENT },
      { gatheringId: 'g-dec', personId: 'p1', status: AttendanceStatus.PRESENT },
    ]);

    const { rows } = await service.of(GROUP, ADMIN);

    // Жовтень — ще не її група, тож це не пропуск і в знаменник не йде.
    expect(states(rows[0].cells)).toEqual([CellState.NOT_YET, CellState.ABSENT, CellState.PRESENT]);
    expect(rows[0]).toMatchObject({ present: 1, counted: 2 });
  });

  it('shows a visit to another group instead of a blank', async () => {
    personFindMany.mockResolvedValue([
      { id: 'p1', firstName: 'Марта', lastName: null, homeGroupId: GROUP, homeGroupJoinedAt: null },
    ]);
    marks(
      [{ gatheringId: 'g-oct', personId: 'p1', status: AttendanceStatus.PRESENT }],
      [visit('2026-12-04T19:00:00.000Z', 'Група Софії')],
    );

    const { rows } = await service.of(GROUP, ADMIN);

    expect(states(rows[0].cells)).toEqual([
      CellState.PRESENT,
      CellState.UNMARKED,
      CellState.ELSEWHERE,
    ]);
    expect(rows[0].cells[2].groups).toEqual(['Група Софії']);
    // Гостювання не пропуск — людина була в церкві, просто не тут.
    expect(rows[0]).toMatchObject({ present: 1, counted: 1 });
  });

  it('finds a visit made on another day of the same week', async () => {
    // Групи зустрічаються в різні дні: своя в пʼятницю, сусідня в середу. По дню
    // такий візит не знайшовся б зовсім, і людина читалася б як «не була».
    personFindMany.mockResolvedValue([
      { id: 'p1', firstName: 'Марта', lastName: null, homeGroupId: GROUP, homeGroupJoinedAt: null },
    ]);
    marks([], [visit('2026-12-02T19:00:00.000Z', 'Група Єгора')]);

    const { rows } = await service.of(GROUP, ADMIN);

    expect(rows[0].cells[2]).toEqual({
      state: CellState.ELSEWHERE,
      groups: ['Група Єгора'],
    });
  });

  it('marks someone who was at both their own group and another', async () => {
    personFindMany.mockResolvedValue([
      { id: 'p1', firstName: 'Марта', lastName: null, homeGroupId: GROUP, homeGroupJoinedAt: null },
    ]);
    marks(
      [{ gatheringId: 'g-dec', personId: 'p1', status: AttendanceStatus.PRESENT }],
      [visit('2026-12-02T19:00:00.000Z', 'Група Єгора')],
    );

    const { rows } = await service.of(GROUP, ADMIN);

    expect(rows[0].cells[2]).toEqual({ state: CellState.BOTH, groups: ['Група Єгора'] });
    // Для своєї групи це звичайна присутність: двічі одну людину не рахуємо.
    expect(rows[0]).toMatchObject({ present: 1, counted: 1 });
  });

  it('keeps the leader in the grid though they are not a member', async () => {
    homeGroupFindUnique.mockResolvedValue({ id: GROUP, name: 'Група', leaderId: 'leader-1' });
    personFindMany.mockResolvedValue([
      {
        id: 'leader-1',
        firstName: 'Антоніна',
        lastName: null,
        homeGroupId: null,
        homeGroupJoinedAt: new Date('2026-12-01'),
      },
    ]);
    marks([{ gatheringId: 'g-dec', personId: 'leader-1', status: AttendanceStatus.PRESENT }]);

    const { rows } = await service.of(GROUP, ADMIN);

    expect(rows[0].isMember).toBe(false);
    // Її дата входу стосується іншої групи, тож тут нічого не штрихує.
    expect(states(rows[0].cells)).toEqual([
      CellState.UNMARKED,
      CellState.UNMARKED,
      CellState.PRESENT,
    ]);
  });

  it('reports no rows when the group has never met', async () => {
    gatheringFindMany.mockResolvedValue([]);
    personFindMany.mockResolvedValue([
      { id: 'p1', firstName: 'Марта', lastName: null, homeGroupId: GROUP, homeGroupJoinedAt: null },
    ]);

    await expect(service.of(GROUP, ADMIN)).resolves.toMatchObject({ rows: [], gatherings: [] });
    expect(attendanceFindMany).not.toHaveBeenCalled();
  });
});
