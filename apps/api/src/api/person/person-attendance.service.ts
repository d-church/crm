import { Injectable } from '@nestjs/common';

import type { Viewer } from '@/api/access/visibility';
import {
  AttendanceGridService,
  isPresent,
  type AttendanceCell,
  type AttendanceGrid,
  type CellState,
} from '@/api/home-group/attendance-grid.service';
import type { AttendanceSignal } from '@/api/home-group/attendance-signals';
import { PrismaService } from '@/infra/prisma/prisma.service';

/** Скільки останніх зустрічей показуємо в картці: пʼять — це приблизно квартал. */
const DEPTH = 5;

/**
 * Відвідуваність однієї людини — для її картки.
 *
 * Лічильник у картці відповідає на перше питання, з яким лідер її відкриває:
 * «як у неї справи». Воно стоїть вище нотаток, бо нотатки читають, коли вже
 * вирішили розбиратися, а цей рядок каже, чи треба.
 *
 * Рахуємо не окремим запитом, а тією самою сіткою групи: усі тонкощі клітинок
 * — дата входу, гостювання в чужій групі, дописані міграцією пропуски — живуть
 * в одному місці, і другий підрахунок неминуче розійшовся б із першим.
 */
@Injectable()
export class PersonAttendanceService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly attendanceGridService: AttendanceGridService,
  ) {}

  public async of(personId: string, viewer: Viewer): Promise<PersonAttendance> {
    const person = await this.prismaService.person.findUnique({
      where: { id: personId },
      select: { homeGroup: { select: { id: true, name: true } } },
    });

    if (!person?.homeGroup) return EMPTY;

    const grid = await this.attendanceGridService.of(person.homeGroup.id, viewer, DEPTH);
    const row = grid.rows.find(({ person: { id } }) => id === personId);

    if (!row) return EMPTY;

    return {
      homeGroup: person.homeGroup,
      // Клітинки й зустрічі будує та сама сітка, тож ідуть рівно поруч.
      cells: row.cells.flatMap((cell, index) => {
        const gathering = grid.gatherings[index];

        return gathering === undefined
          ? []
          : [
              {
                gatheringId: gathering.id,
                startsAt: gathering.startsAt,
                state: cell.state,
                // Де ще людина була того тижня — для картки це головна новина.
                groups: cell.groups,
              },
            ];
      }),
      present: row.present,
      counted: row.counted,
      lastPresentAt: lastPresent(row.cells, grid.gatherings),
      signal: grid.attention.find(({ person: { id } }) => id === personId)?.signal ?? null,
    };
  }
}

const EMPTY: PersonAttendance = {
  homeGroup: null,
  cells: [],
  present: 0,
  counted: 0,
  lastPresentAt: null,
  signal: null,
};

const lastPresent = (
  cells: AttendanceCell[],
  gatherings: AttendanceGrid['gatherings'],
): Date | null => {
  for (let index = cells.length - 1; index >= 0; index -= 1) {
    const cell = cells[index];

    if (cell !== undefined && isPresent(cell.state)) return gatherings[index]?.startsAt ?? null;
  }

  return null;
};

export type PersonAttendance = {
  /** Порожня, коли людина не в групі: тоді й рахувати нічого. */
  homeGroup: { id: string; name: string } | null;
  cells: { gatheringId: string; startsAt: Date; state: CellState; groups: string[] }[];
  present: number;
  counted: number;
  lastPresentAt: Date | null;
  /** Та сама фраза, що й у списку «Потребують уваги», або нічого. */
  signal: AttendanceSignal | null;
};
