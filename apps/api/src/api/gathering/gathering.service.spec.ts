import { BadRequestException } from '@nestjs/common';

import type { Prisma } from '@generated/prisma/client';
import type { Viewer } from '@/api/access/visibility';
import { AttendanceStatus, Role, type PrismaService } from '@/infra/prisma/prisma.service';

import { GatheringService } from './gathering.service';

const GROUP_ID = '00000000-0000-4000-8000-000000000010';
const LEADER: Viewer = {
  id: 'user-leader',
  personId: 'person-leader',
  roles: [Role.LEADER],
  scopes: [{ communityId: null, homeGroupId: GROUP_ID, ministryId: null, trainingId: null }],
};

/** Зустріч домашньої групи після переходу на повне відмічання. */
const gathering = {
  id: 'gathering-1',
  typeId: 'type-1',
  title: null,
  startsAt: new Date('2026-12-18T18:00:00.000Z'),
  note: null,
  guestCount: 0,
  communityId: null,
  homeGroupId: GROUP_ID,
  ministryId: null,
  trainingId: null,
  type: { id: 'type-1', name: 'Домашня група' },
  community: null,
  homeGroup: { id: GROUP_ID, name: 'Домашня група Тоні' },
  ministry: null,
  training: null,
  _count: { attendances: 0 },
  createdAt: new Date('2026-12-01'),
  updatedAt: new Date('2026-12-01'),
};

const people = [
  { id: 'person-a', firstName: 'Тимофій', lastName: 'Виноградов' },
  { id: 'person-b', firstName: 'Марта', lastName: 'Залізняк' },
];

describe('GatheringService', () => {
  const findFirst = jest.fn();
  const personFindMany = jest.fn();
  const attendanceFindMany = jest.fn();
  const attendanceGroupBy = jest.fn();
  const upsert = jest.fn();
  const transaction = jest.fn();

  const service = new GatheringService({
    gathering: { findFirst },
    person: { findMany: personFindMany },
    attendance: { findMany: attendanceFindMany, groupBy: attendanceGroupBy, upsert },
    $transaction: transaction,
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    findFirst.mockResolvedValue(gathering);
    personFindMany.mockResolvedValue(people);
    attendanceFindMany.mockResolvedValue([]);
    attendanceGroupBy.mockResolvedValue([]);
    transaction.mockResolvedValue([]);
  });

  const marks = [
    { personId: 'person-a', status: AttendanceStatus.PRESENT },
    { personId: 'person-b', status: AttendanceStatus.ABSENT },
  ];
  const markedBy = { id: 'user-leader', name: 'Антоніна Гаврищишин' };

  describe('roster', () => {
    it('takes the group as it stood on the date of the gathering', async () => {
      await service.roster('gathering-1', LEADER);

      const [args] = personFindMany.mock.calls[0] as [{ where: Prisma.PersonWhereInput }];
      const where = JSON.stringify(args.where);

      // Новачка, якого привели після цієї зустрічі, відмічати на ній нічого:
      // інакше він одразу отримує чергу вигаданих пропусків.
      expect(where).toContain('homeGroupJoinedAt');
      expect(where).toContain('2026-12-18');
    });
  });

  describe('mark', () => {
    it('saves when every person in the roster has an answer', async () => {
      await expect(service.mark('gathering-1', { marks }, LEADER, markedBy)).resolves.toEqual({
        saved: 2,
      });
    });

    it('refuses a home group left half marked', async () => {
      await expect(
        service.mark('gathering-1', { marks: marks.slice(0, 1) }, LEADER, markedBy),
      ).rejects.toThrow(BadRequestException);
      expect(transaction).not.toHaveBeenCalled();
    });

    it('counts a mark already in the database as an answer', async () => {
      attendanceFindMany.mockResolvedValue([
        { personId: 'person-b', status: AttendanceStatus.ABSENT },
      ]);

      await expect(
        service.mark('gathering-1', { marks: marks.slice(0, 1) }, LEADER, markedBy),
      ).resolves.toEqual({ saved: 1 });
    });

    it('names how many are missing so the leader knows what is left', async () => {
      await expect(service.mark('gathering-1', { marks: [] }, LEADER, markedBy)).rejects.toThrow(
        /Не відмічено людей: 2/,
      );
    });

    it('lets an older gathering be corrected one mark at a time', async () => {
      // Інакше правка однієї відмітки за жовтень вимагала б відтворити з памʼяті
      // всю зустріч двомісячної давнини.
      findFirst.mockResolvedValue({ ...gathering, startsAt: new Date('2026-10-10T18:00:00.000Z') });

      await expect(
        service.mark('gathering-1', { marks: marks.slice(0, 1) }, LEADER, markedBy),
      ).resolves.toEqual({ saved: 1 });
    });

    it('leaves gatherings outside a home group alone', async () => {
      // Недільне служіння відмічають вибірково — там повного списку не буває.
      findFirst.mockResolvedValue({ ...gathering, homeGroupId: null, homeGroup: null });

      await expect(
        service.mark('gathering-1', { marks: marks.slice(0, 1) }, LEADER, markedBy),
      ).resolves.toEqual({ saved: 1 });
    });
  });
});
