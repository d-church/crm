import { useCallback, useEffect, useMemo, useState } from 'react';

import { api, ApiError } from './api';
import { Guests } from './Guests';
import { useMainButton } from './useMainButton';
import { cheer, complain, guardClosing, tap } from './telegram';
import { personName, type Gathering, type RosterEntry, type Status } from './types';

/**
 * Відмічання зустрічі — те, заради чого цей застосунок існує.
 *
 * Усе підпорядковано одному: лідер стоїть у коридорі з телефоном в одній руці.
 * Великі цілі під палець, відгук на дотик, збереження на телеграмівській кнопці
 * — вона завжди внизу екрана й не ховається за клавіатурою.
 */
const BUFFER_KEY = (gatheringId: string) => `tg.marks.${gatheringId}`;

export const Marking = ({ gathering, onDone }: { gathering: Gathering; onDone: () => void }) => {
  const [roster, setRoster] = useState<RosterEntry[] | null>(null);
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get<RosterEntry[]>(`/gatherings/${gathering.id}/roster`)
      .then((entries) => {
        setRoster(entries);
        // Те, що не доїхало минулого разу, важливіше за порожній екран: мережа
        // в підвалі зникає якраз на «Зберегти».
        setMarks({ ...fromRoster(entries), ...readBuffer(gathering.id) });
      })
      .catch((cause: unknown) =>
        setError(cause instanceof ApiError ? cause.message : 'Не вдалося завантажити список'),
      );
  }, [gathering.id]);

  /**
   * Перечитати склад групи, не зачепивши незбереженого.
   *
   * Потрібне після «завести людину»: новенький одразу стає учасником групи, а
   * не гостем, тож має зʼявитися у списку. Наявні відмітки накладаємо зверху —
   * лідер міг устигнути наклацати половину, і втратити це через появу одного
   * рядка було б знущанням.
   */
  const refreshRoster = useCallback(() => {
    api
      .get<RosterEntry[]>(`/gatherings/${gathering.id}/roster`)
      .then((entries) => {
        setRoster(entries);
        setMarks((current) => ({ ...fromRoster(entries), ...current }));
      })
      .catch(() => {
        /* список лишається як був — лідер просто не побачить новенького до оновлення */
      });
  }, [gathering.id]);

  const left = useMemo(
    () => (roster ?? []).filter(({ id }) => marks[id] === undefined).length,
    [roster, marks],
  );

  const dirty = useMemo(() => {
    if (roster === null) return false;

    return roster.some(({ id, status }) => (marks[id] ?? null) !== status);
  }, [roster, marks]);

  useEffect(() => guardClosing(dirty), [dirty]);

  const set = useCallback((personId: string, status: Status) => {
    tap();
    setMarks((current) => ({ ...current, [personId]: status }));
  }, []);

  const fill = useCallback(
    (status: Status, onlyEmpty: boolean) => {
      tap();
      setMarks((current) => {
        const next = { ...current };

        for (const { id } of roster ?? []) {
          if (!onlyEmpty || next[id] === undefined) next[id] = status;
        }

        return next;
      });
    },
    [roster],
  );

  const save = useCallback(async () => {
    if (roster === null || saving) return;

    const payload = roster
      .filter(({ id }) => marks[id] !== undefined)
      .map(({ id }) => ({ personId: id, status: marks[id] }));

    if (payload.length === 0) return;

    setSaving(true);
    setError(null);
    // Пишемо в буфер до відправки, а не після: якщо застосунок закриють просто
    // зараз, робота не зникне.
    writeBuffer(gathering.id, marks);

    try {
      await api.post(`/gatherings/${gathering.id}/attendance`, { marks: payload });
      clearBuffer(gathering.id);
      guardClosing(false);
      cheer();
      onDone();
    } catch (cause: unknown) {
      complain();
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'Немає звʼязку. Відмітки збережено на телефоні — спробуйте ще раз',
      );
    } finally {
      setSaving(false);
    }
  }, [roster, marks, saving, gathering.id, onDone]);

  const hasMainButton = useMainButton({
    text: saving ? 'Зберігаємо…' : 'Зберегти',
    visible: roster !== null && dirty,
    disabled: saving,
    progress: saving,
    onClick: () => void save(),
  });

  if (roster === null && error === null) return <Centered text="Завантажуємо…" />;

  return (
    <main className="mx-auto flex max-w-md flex-col gap-3 p-4 pb-24">
      <header className="flex flex-col gap-0.5">
        <h1 className="text-[20px] font-light">{gathering.homeGroup?.name ?? 'Зустріч'}</h1>
        <span className="text-hint text-[12.5px]">{longDate(gathering.startsAt)}</span>
      </header>

      {error !== null && (
        <p className="text-warn border-warn/30 bg-warn/5 rounded-xl border px-3.5 py-2.5 text-[13px] leading-relaxed">
          {error}
        </p>
      )}

      {roster !== null && (
        <>
          <div className="flex items-center justify-between gap-3">
            <span className={`text-[12.5px] ${left === 0 ? 'text-hint' : 'text-warn'}`}>
              {left === 0 ? 'Відмічено всіх' : `Залишилось: ${left}`}
            </span>
            <span className="flex gap-2">
              <Chip onClick={() => fill('PRESENT', false)}>усі були</Chip>
              <Chip onClick={() => fill('ABSENT', true)}>решту — не був</Chip>
            </span>
          </div>

          <ul className="flex flex-col gap-1.5">
            {roster.map((entry) => (
              <li
                key={entry.id}
                className="bg-section border-line flex items-center gap-3 rounded-xl border py-1.5 pr-1.5 pl-4"
              >
                <span className="min-w-0 flex-1 truncate text-[15px]">{personName(entry)}</span>
                <Target
                  active={marks[entry.id] === 'PRESENT'}
                  tone="yes"
                  label={`Був: ${personName(entry)}`}
                  onClick={() => set(entry.id, 'PRESENT')}
                />
                <Target
                  active={marks[entry.id] === 'ABSENT'}
                  tone="no"
                  label={`Не був: ${personName(entry)}`}
                  onClick={() => set(entry.id, 'ABSENT')}
                />
              </li>
            ))}
          </ul>

          <Guests gatheringId={gathering.id} onPersonJoined={refreshRoster} />
        </>
      )}

      {/*
        Запасний шлях, коли скрипт телеграма не доїхав: без нього головної
        кнопки нема, і відмітки нікуди не збережеш. Поганий інтернет не має
        коштувати лідеру втраченої роботи.
      */}
      {!hasMainButton && dirty && (
        <div className="fixed inset-x-0 bottom-0 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="bg-brand text-brand-ink mx-auto flex h-12 w-full max-w-md items-center justify-center rounded-xl text-[15px] disabled:opacity-60"
          >
            {saving ? 'Зберігаємо…' : 'Зберегти'}
          </button>
        </div>
      )}
    </main>
  );
};

/**
 * Ціль під палець.
 *
 * 44 точки — не забаганка дизайну, а той розмір, нижче якого промахи стають
 * регулярними. Промах тут означає неправильну відмітку, а не просто незручність.
 */
const Target = ({
  active,
  tone,
  label,
  onClick,
}: {
  active: boolean;
  tone: 'yes' | 'no';
  label: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    aria-label={label}
    aria-pressed={active}
    onClick={onClick}
    className={[
      'grid size-11 shrink-0 place-items-center rounded-full border text-[17px] transition-colors',
      active
        ? tone === 'yes'
          ? 'bg-brand text-brand-ink border-brand'
          : 'border-hint text-hint bg-transparent'
        : 'border-line text-hint/50',
    ].join(' ')}
  >
    {tone === 'yes' ? '✓' : '✕'}
  </button>
);

const Chip = ({ children, onClick }: { children: string; onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    className="border-line text-hint h-8 rounded-full border px-3 text-[12px]"
  >
    {children}
  </button>
);

const Centered = ({ text }: { text: string }) => (
  <main className="flex h-full items-center justify-center p-8">
    <p className="text-hint text-[14px]">{text}</p>
  </main>
);

const fromRoster = (entries: RosterEntry[]): Record<string, Status> =>
  Object.fromEntries(
    entries.filter(({ status }) => status !== null).map(({ id, status }) => [id, status as Status]),
  );

const readBuffer = (gatheringId: string): Record<string, Status> => {
  try {
    const raw = localStorage.getItem(BUFFER_KEY(gatheringId));

    return raw === null ? {} : (JSON.parse(raw) as Record<string, Status>);
  } catch {
    return {};
  }
};

const writeBuffer = (gatheringId: string, marks: Record<string, Status>): void => {
  try {
    localStorage.setItem(BUFFER_KEY(gatheringId), JSON.stringify(marks));
  } catch {
    /* без сховища просто працюємо без страхівки */
  }
};

const clearBuffer = (gatheringId: string): void => {
  try {
    localStorage.removeItem(BUFFER_KEY(gatheringId));
  } catch {
    /* нічого страшного: буфер перезапишеться наступного разу */
  }
};

const longDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', weekday: 'long' });
