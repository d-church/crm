import { BadRequestException } from '@nestjs/common';

import type { Viewer } from '@/api/access/visibility';
import { AttendanceStatus, Role, type PrismaService } from '@/infra/prisma/prisma.service';

import type { GatheringService } from './gathering.service';
import { GuestService } from './guest.service';

const GROUP = 'group-1';
const VIEWER: Viewer = { id: 'u', personId: null, roles: [Role.LEADER], scopes: [] };
const markedBy = { id: 'u', name: 'Антоніна' };

describe('GuestService', () => {
  const findOne = jest.fn();
  const personFindMany = jest.fn();
  const attendanceFindMany = jest.fn();
  const createMany = jest.fn();
  const deleteMany = jest.fn();

  const service = new GuestService(
    {
      person: { findMany: personFindMany },
      attendance: { findMany: attendanceFindMany, createMany, deleteMany },
    } as unknown as PrismaService,
    { findOne } as unknown as GatheringService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    findOne.mockResolvedValue({ id: 'g1', homeGroupId: GROUP });
    attendanceFindMany.mockResolvedValue([]);
    createMany.mockResolvedValue({ count: 1 });
  });

  /** Склад групи, потім спільноти, потім кандидати — у порядку запитів сервісу. */
  const people = (...batches: unknown[][]) => {
    for (const batch of batches) personFindMany.mockResolvedValueOnce(batch);
  };

  describe('pool', () => {
    it('asks the database nothing for a one-letter query', async () => {
      await expect(service.pool('g1', 'Ч', VIEWER)).resolves.toEqual([]);
      expect(personFindMany).not.toHaveBeenCalled();
    });

    it('searches inside the communities of the group, not the whole church', async () => {
      people(
        [{ communities: [{ id: 'c-youth' }] }],
        [{ id: 'm1' }],
        [{ id: 'x', firstName: 'Ілля', lastName: 'Чечель', homeGroup: { name: 'Група Кирила' } }],
      );

      await expect(service.pool('g1', 'Чеч', VIEWER)).resolves.toEqual([
        { id: 'x', firstName: 'Ілля', lastName: 'Чечель', homeGroupName: 'Група Кирила' },
      ]);

      const [candidates] = personFindMany.mock.calls[2] as [{ where: { communities: unknown } }];

      expect(candidates.where.communities).toEqual({ some: { id: { in: ['c-youth'] } } });
    });

    it('returns nobody when the group belongs to no community', async () => {
      people([{ communities: [] }], [{ id: 'm1' }]);

      await expect(service.pool('g1', 'Чеч', VIEWER)).resolves.toEqual([]);
    });
  });

  describe('add', () => {
    it('marks a guest present without touching the roster', async () => {
      people([{ communities: [{ id: 'c-youth' }] }], [{ id: 'm1' }], [{ id: 'x' }]);

      await expect(service.add('g1', ['x'], VIEWER, markedBy)).resolves.toEqual({ added: 1 });
      expect(createMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: [expect.objectContaining({ personId: 'x', status: AttendanceStatus.PRESENT })],
        }),
      );
    });

    it('refuses an id that is outside the group communities', async () => {
      // Інакше через цей маршрут можна було б проставити відмітку будь-кому в
      // церкві, знаючи саме лише id.
      people([{ communities: [{ id: 'c-youth' }] }], [{ id: 'm1' }], []);

      await expect(service.add('g1', ['stranger'], VIEWER, markedBy)).resolves.toEqual({
        added: 0,
      });
      expect(createMany).not.toHaveBeenCalled();
    });
  });

  it('will not let a group member be dropped through the guest route', async () => {
    people([{ id: 'm1' }]);

    await expect(service.remove('g1', 'm1', VIEWER)).rejects.toThrow(BadRequestException);
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('has nothing to do outside a home group', async () => {
    findOne.mockResolvedValue({ id: 'g1', homeGroupId: null });

    await expect(service.list('g1', VIEWER)).rejects.toThrow(BadRequestException);
  });
});
