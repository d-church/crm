import { PersonGender } from '@generated/prisma/client';

import { CellState, isPresent, type AttendanceCell } from './attendance-grid.service';

/**
 * Коли пропуски стають сигналом.
 *
 * Сітка з крапочок чесна, але її ніхто не вивчає щотижня. Лідер помічає, що
 * людина зникла, коли вона вже зникла. Тому з тих самих клітинок виводимо
 * фразу, яка сама приходить у список «Потребують уваги».
 *
 * Правило одне на людину й у такому порядку: спершу «не була жодного разу» —
 * це найгірший випадок, людину записали в групу й вона не дійшла; далі серія
 * поспіль — зникла та, що ходила; далі рідкість — ходить, але ледь.
 *
 * Поріг у три зустрічі поспіль — це півтора місяця при зустрічах раз на два
 * тижні. Дві — ще не сигнал: хтось хворів, хтось поїхав.
 */
const MISSED_IN_A_ROW = 3;

/** Від скількох зустрічей має сенс рахувати рідкість. */
const RARE_SINCE = 4;
const RARE_SHARE = 0.25;

export const SignalKind = {
  NEVER: 'NEVER',
  ELSEWHERE_ONLY: 'ELSEWHERE_ONLY',
  IN_A_ROW: 'IN_A_ROW',
  RARELY: 'RARELY',
} as const;

export type SignalKind = (typeof SignalKind)[keyof typeof SignalKind];

export type AttendanceSignal = { kind: SignalKind; text: string };

type SignalRow = {
  person: { gender?: PersonGender | null };
  joinedAt: Date | null;
  cells: AttendanceCell[];
  present: number;
  counted: number;
};

export const signalFor = (
  row: SignalRow,
  gatherings: { startsAt: Date }[],
): AttendanceSignal | null => {
  const { counted, present, cells, joinedAt } = row;
  const was = form(row.person.gender);

  if (counted < 2) return null;

  if (present === 0) {
    // Та, що ходить у сусідню домашку, не зникла — вона просто не тут. Сказати
    // про неї «не була жодного разу» формально правда, а по суті наклеп, і
    // лідер подзвонив би з геть не тією розмовою.
    if (cells.some(({ state }) => state === CellState.ELSEWHERE)) {
      return { kind: SignalKind.ELSEWHERE_ONLY, text: 'ходить в іншу групу, не у вашу' };
    }

    const never = was === null ? 'жодного відвідування' : `${was.not} жодного разу`;

    return {
      kind: SignalKind.NEVER,
      text:
        joinedAt === null
          ? `${never} за ${counted} ${meetings(counted)}`
          : `у групі з ${day(joinedAt)}, ${never}`,
    };
  }

  const inARow = tailMisses(cells);

  if (inARow >= MISSED_IN_A_ROW) {
    return {
      kind: SignalKind.IN_A_ROW,
      text:
        was === null
          ? `${inARow} ${misses(inARow)} поспіль`
          : `${was.not} ${inARow} ${meetings(inARow)} поспіль`,
    };
  }

  if (counted >= RARE_SINCE && present / counted <= RARE_SHARE) {
    const last = lastPresent(cells, gatherings);
    const rarely = was === null ? `${present} з ${counted}` : `${was.yes} ${present} з ${counted}`;

    return {
      kind: SignalKind.RARELY,
      text: `${rarely}${last === null ? '' : `, востаннє ${day(last)}`}`,
    };
  }

  return null;
};

/**
 * Скільки зустрічей поспіль пропущено, рахуючи від останньої.
 *
 * Гостювання в іншій групі серію розриває, але не продовжує: людина була в
 * церкві, просто не тут, і дзвонити їй з приводу зникнення немає про що.
 * «Ще не в групі» й «не відмічено» серію просто не рахують — у першому випадку
 * людини не було, у другому ми не знаємо, і вигадувати не будемо.
 */
const tailMisses = (cells: AttendanceCell[]): number => {
  let missed = 0;

  for (let index = cells.length - 1; index >= 0; index -= 1) {
    if (cells[index]?.state !== CellState.ABSENT) break;

    missed += 1;
  }

  return missed;
};

const lastPresent = (cells: AttendanceCell[], gatherings: { startsAt: Date }[]): Date | null => {
  for (let index = cells.length - 1; index >= 0; index -= 1) {
    const cell = cells[index];

    if (cell !== undefined && isPresent(cell.state)) return gatherings[index]?.startsAt ?? null;
  }

  return null;
};

/**
 * «Не була» чи «не був» — мову не обійти.
 *
 * Стать тепер обовʼязкова при створенні, але старі картки її не мають. Для них
 * `null`, і фраза будується без дієслова взагалі: «3 пропуски поспіль» замість
 * «не приходив(ла)». Дужки в інтерфейсі — ознака того, що програма не впоралася
 * з мовою, і читати їх неприємно.
 */
const form = (gender: PersonGender | null | undefined) => {
  if (gender === PersonGender.FEMALE) return { not: 'не була', yes: 'була' };
  if (gender === PersonGender.MALE) return { not: 'не був', yes: 'був' };

  return null;
};

const misses = (count: number): string => {
  if (count % 10 === 1 && count % 100 !== 11) return 'пропуск';
  if ([2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100)) return 'пропуски';

  return 'пропусків';
};

const meetings = (count: number): string => {
  if (count % 10 === 1 && count % 100 !== 11) return 'зустріч';
  if ([2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100)) return 'зустрічі';

  return 'зустрічей';
};

const day = (date: Date): string =>
  date.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
