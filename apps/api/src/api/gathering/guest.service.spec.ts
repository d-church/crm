import { BadRequestException } from '@nestjs/common';

import type { Viewer } from '@/api/access/visibility';
import type { ActivityService } from '@/api/activity/activity.service';
import {
  AttendanceStatus,
  CareOrigin,
  HomeGroupRole,
  PersonGender,
  Role,
  type PrismaService,
} from '@/infra/prisma/prisma.service';

import type { GatheringService } from './gathering.service';
import { GuestService } from './guest.service';

const GROUP = 'group-1';
const VIEWER: Viewer = { id: 'u', personId: null, roles: [Role.LEADER], scopes: [] };
const markedBy = { id: 'u', name: 'Антоніна' };

describe('GuestService', () => {
  const findOne = jest.fn();
  const personFindMany = jest.fn();
  const personCreate = jest.fn();
  const attendanceFindMany = jest.fn();
  const attendanceCreate = jest.fn();
  const createMany = jest.fn();
  const careCreateMany = jest.fn();
  const deleteMany = jest.fn();
  const homeGroupFindUnique = jest.fn();
  const eventTypeFindFirst = jest.fn();

  const service = new GuestService(
    {
      person: { findMany: personFindMany, create: personCreate },
      personCare: { createMany: careCreateMany },
      homeGroup: { findUnique: homeGroupFindUnique },
      eventType: { findFirst: eventTypeFindFirst },
      attendance: {
        findMany: attendanceFindMany,
        create: attendanceCreate,
        createMany,
        deleteMany,
      },
    } as unknown as PrismaService,
    { findOne } as unknown as GatheringService,
    { log: jest.fn() } as unknown as ActivityService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    findOne.mockResolvedValue({ id: 'g1', homeGroupId: GROUP, startsAt: new Date('2026-12-04') });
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

  describe('createNewcomer', () => {
    const dto = { firstName: 'Даня', gender: PersonGender.MALE };

    beforeEach(() => {
      people([{ communities: [{ id: 'c-youth' }] }]);
      homeGroupFindUnique.mockResolvedValue({ leaderId: 'leader' });
      eventTypeFindFirst.mockResolvedValue({ id: 'type-hg' });
      personCreate.mockResolvedValue({ id: 'new', firstName: 'Даня', lastName: null });
    });

    it('dates the newcomer by the meeting, not by today', async () => {
      // Зустріч відмічають заднім числом. Сьогоднішня дата входження викинула б
      // людину з її ж першого вечора: сітка показала б «ще не в групі».
      await service.createNewcomer('g1', dto, VIEWER, markedBy);

      const [args] = personCreate.mock.calls[0] as [{ data: Record<string, unknown> }];

      expect(args.data).toMatchObject({
        homeGroupId: GROUP,
        homeGroupRole: HomeGroupRole.GUEST,
        homeGroupJoinedAt: new Date('2026-12-04'),
        firstVisitAt: new Date('2026-12-04'),
        connectedBy: 'Антоніна',
      });
      const [mark] = attendanceCreate.mock.calls[0] as [{ data: Record<string, unknown> }];

      expect(mark.data).toMatchObject({ personId: 'new', status: AttendanceStatus.PRESENT });
    });

    it('takes the community from the group, not from the access scopes', async () => {
      // Інакше лідеру довелося б видати область на спільноту, і він побачив би
      // всі її дві сотні людей замість дванадцяти своїх.
      await service.createNewcomer('g1', dto, VIEWER, markedBy);

      const [args] = personCreate.mock.calls[0] as [{ data: { communities: unknown } }];

      expect(args.data.communities).toEqual({ connect: [{ id: 'c-youth' }] });
    });

    it('opens care for the leader and for whoever created the person', async () => {
      await service.createNewcomer('g1', dto, { ...VIEWER, personId: 'connect' }, markedBy);

      expect(careCreateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: [
            {
              personId: 'new',
              caregiverId: 'leader',
              origin: CareOrigin.HOME_GROUP,
              since: new Date('2026-12-04'),
            },
            {
              personId: 'new',
              caregiverId: 'connect',
              origin: CareOrigin.CONNECT,
              since: new Date('2026-12-04'),
            },
          ],
        }),
      );
    });

    it('keeps CONNECT when the leader creates the person on their own group', async () => {
      // Відкрита опіка на пару «людина — попечитель» одна: її стереже унікальний
      // індекс. Лишитися має CONNECT, інакше новенький не потрапить на борду.
      await service.createNewcomer('g1', dto, { ...VIEWER, personId: 'leader' }, markedBy);

      expect(careCreateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: [expect.objectContaining({ caregiverId: 'leader', origin: CareOrigin.CONNECT })],
        }),
      );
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
