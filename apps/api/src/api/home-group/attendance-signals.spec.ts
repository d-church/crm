import { PersonGender } from '@/infra/prisma/prisma.service';

import { CellState, isPresent } from './attendance-grid.service';
import { signalFor, SignalKind } from './attendance-signals';

const gatherings = ['10.10', '23.10', '06.11', '20.11', '04.12'].map((label) => {
  const [day, month] = label.split('.');

  return { startsAt: new Date(`2026-${month}-${day}T18:00:00.000Z`) };
});

/**
 * p — був, b — був і в своїй, і в чужій, a — не був, v — був лише в іншій,
 * n — ще не в групі, u — не відмічено.
 */
const row = (code: string, gender: PersonGender | null = PersonGender.FEMALE, joinedAt = null) => {
  const cells = [...code].map((key) => ({
    state: {
      p: CellState.PRESENT,
      b: CellState.BOTH,
      a: CellState.ABSENT,
      v: CellState.ELSEWHERE,
      n: CellState.NOT_YET,
      u: CellState.UNMARKED,
    }[key] as CellState,
    groups: key === 'v' || key === 'b' ? ['Група Софії'] : [],
  }));

  return {
    person: { gender },
    joinedAt,
    cells,
    present: cells.filter(({ state }) => isPresent(state)).length,
    counted: cells.filter(({ state }) => isPresent(state) || state === CellState.ABSENT).length,
  };
};

describe('signalFor', () => {
  it('says nothing about someone who comes', () => {
    expect(signalFor(row('ppppp'), gatherings)).toBeNull();
    expect(signalFor(row('ppapp'), gatherings)).toBeNull();
  });

  it('counts a run of misses from the last meeting', () => {
    expect(signalFor(row('ppaaa'), gatherings)).toEqual({
      kind: SignalKind.IN_A_ROW,
      text: 'не була 3 зустрічі поспіль',
    });
  });

  it('stays silent at two misses — someone was ill, someone was away', () => {
    expect(signalFor(row('pppaa'), gatherings)).toBeNull();
  });

  it('does not count a run that a visit elsewhere broke', () => {
    // Людина була в церкві, просто не тут: дзвонити їй про зникнення нема про що.
    expect(signalFor(row('ppava'), gatherings)).toBeNull();
  });

  it('says where the person actually goes instead of calling her missing', () => {
    expect(signalFor(row('aavaa'), gatherings)).toEqual({
      kind: SignalKind.ELSEWHERE_ONLY,
      text: 'ходить в іншу групу, не у вашу',
    });
  });

  it('names the join date when the person never came', () => {
    const since = new Date('2026-11-18T00:00:00.000Z');

    expect(signalFor({ ...row('nnnaa'), joinedAt: since }, gatherings)).toEqual({
      kind: SignalKind.NEVER,
      text: 'у групі з 18.11, не була жодного разу',
    });
  });

  it('reports rarity with the last time the person came', () => {
    // Серія обірвана — але приходить вона раз на пʼять разів, і це теж сигнал.
    expect(signalFor(row('aapaa'), gatherings)).toEqual({
      kind: SignalKind.RARELY,
      text: 'була 1 з 5, востаннє 06.11',
    });
  });

  it('does not call two of five a rarity', () => {
    expect(signalFor(row('paapa'), gatherings)).toBeNull();
  });

  it('matches the verb to gender, because Ukrainian gives no way around it', () => {
    expect(signalFor(row('ppaaa', PersonGender.MALE), gatherings)?.text).toBe(
      'не був 3 зустрічі поспіль',
    );
    // Без статі фраза будується без дієслова: дужки «(ла)» в інтерфейсі — це
    // видима поразка програми перед мовою.
    expect(signalFor(row('ppaaa', null), gatherings)?.text).toBe('3 пропуски поспіль');
  });

  it('judges nobody on one meeting', () => {
    // Людина щойно в групі: одна пропущена зустріч ще нічого не означає.
    expect(signalFor(row('nnnna'), gatherings)).toBeNull();
  });

  it('ignores meetings that are not hers to miss', () => {
    // «Ще не в групі» й «не відмічено» в знаменник не йдуть, тож «жодного разу»
    // рахується від того, що людина справді могла відвідати.
    expect(signalFor(row('uunaa'), gatherings)).toEqual({
      kind: SignalKind.NEVER,
      text: 'не була жодного разу за 2 зустрічі',
    });
  });
});
