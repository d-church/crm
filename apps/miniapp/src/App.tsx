import { useCallback, useEffect, useState } from 'react';

import { api, ApiError, hasTokens, login } from './api';
import { Groups } from './Groups';
import { Marking } from './Marking';
import { NewGathering } from './NewGathering';
import { People } from './People';
import { isInsideTelegram, tap } from './telegram';
import type { Gathering, GroupSummary } from './types';

/**
 * Маршрутизації тут немає навмисно.
 *
 * Екранів жменя, переходи між ними лінійні, а історію в телеграмі однаково веде
 * сам телеграм своєю кнопкою «назад». Бібліотека роутера коштувала б більше за
 * всю цю логіку й важила б більше за половину застосунку.
 */
type Screen =
  | { name: 'list' }
  | { name: 'marking'; gathering: Gathering }
  | { name: 'groups' }
  | { name: 'people'; group: GroupSummary };

/** Скільки днів назад і вперед шукаємо зустрічі. */
const PAST_DAYS = 21;
const AHEAD_DAYS = 7;

export const App = () => {
  const [ready, setReady] = useState(hasTokens());
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'list' });
  const [groups, setGroups] = useState<GroupSummary[] | null>(null);

  // Поза телеграмом підписаного initData просто нема, тож це видно одразу при
  // рендері — у стан це класти нічого.
  const insideTelegram = isInsideTelegram();

  useEffect(() => {
    if (ready || !insideTelegram) return;

    login()
      .then(() => setReady(true))
      .catch((cause: unknown) =>
        setError(cause instanceof ApiError ? cause.message : 'Не вдалося увійти'),
      );
  }, [ready, insideTelegram]);

  // Зведення вирішує, як виглядає друга вкладка: у лідера однієї групи це
  // одразу його люди, у керівника — список груп. Питати користувача, хто він,
  // не треба: це вже знає сервер.
  useEffect(() => {
    if (!ready) return;

    api
      .get<GroupSummary[]>('/home-groups/summary')
      .then(setGroups)
      .catch(() => setGroups([]));
  }, [ready]);

  // Тільки для тих, хто ще не заходив: у кого токени вже є, той працює далі
  // навіть коли скрипт телеграма цього разу не доїхав.
  if (!ready && !insideTelegram) return <Message text="Застосунок відкривається з телеграма" />;
  if (error !== null) return <Message text={error} />;
  if (!ready) return <Message text="Заходимо…" />;

  // Відмічання займає весь екран: панель унизу забирала б місце в списку людей
  // і ще й сперечалася б з головною кнопкою телеграма.
  if (screen.name === 'marking') {
    return <Marking gathering={screen.gathering} onDone={() => setScreen({ name: 'list' })} />;
  }

  const single = groups !== null && groups.length === 1 ? groups[0] : null;
  const many = groups !== null && groups.length > 1;

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1">
        {screen.name === 'list' && (
          <GatheringList
            groups={groups ?? []}
            onPick={(gathering) => setScreen({ name: 'marking', gathering })}
          />
        )}
        {screen.name === 'groups' && groups !== null && (
          <Groups groups={groups} onPick={(group) => setScreen({ name: 'people', group })} />
        )}
        {screen.name === 'people' && <People groupId={screen.group.id} name={screen.group.name} />}
      </div>

      {(single !== null || many) && (
        <Tabs
          active={screen.name}
          hasGroups={many}
          onGatherings={() => setScreen({ name: 'list' })}
          onPeople={() =>
            setScreen(many ? { name: 'groups' } : { name: 'people', group: single as GroupSummary })
          }
        />
      )}
    </div>
  );
};

/**
 * Дві вкладки — більше тут і не треба.
 *
 * Панель стоїть унизу, а не вгорі: великий палець дістає до неї не тягнучись, і
 * саме так влаштовані всі застосунки, якими лідери користуються щодня.
 */
const Tabs = ({
  active,
  hasGroups,
  onGatherings,
  onPeople,
}: {
  active: Screen['name'];
  hasGroups: boolean;
  onGatherings: () => void;
  onPeople: () => void;
}) => (
  <nav className="border-line bg-bg sticky bottom-0 flex border-t pb-[env(safe-area-inset-bottom)]">
    <Tab label="Зустрічі" active={active === 'list'} onClick={onGatherings} />
    <Tab
      label={hasGroups ? 'Групи' : 'Мої люди'}
      active={active === 'groups' || active === 'people'}
      onClick={onPeople}
    />
  </nav>
);

const Tab = ({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) => (
  <button
    type="button"
    aria-current={active ? 'page' : undefined}
    onClick={() => {
      tap();
      onClick();
    }}
    className={`h-13 flex-1 text-[13px] ${active ? 'text-ink' : 'text-hint/60'}`}
  >
    {label}
  </button>
);

const GatheringList = ({
  groups,
  onPick,
}: {
  groups: GroupSummary[];
  onPick: (gathering: Gathering) => void;
}) => {
  const [gatherings, setGatherings] = useState<Gathering[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    const from = shiftDays(new Date(), -PAST_DAYS);
    const to = shiftDays(new Date(), AHEAD_DAYS);

    api
      .get<Gathering[]>(`/gatherings?from=${day(from)}&to=${day(to)}`)
      .then((all) => setGatherings(all.filter(({ homeGroup }) => homeGroup !== null)))
      .catch((cause: unknown) =>
        setError(cause instanceof ApiError ? cause.message : 'Не вдалося завантажити'),
      );
  }, []);

  useEffect(load, [load]);

  if (error !== null) return <Message text={error} />;
  if (gatherings === null) return <Message text="Завантажуємо…" />;

  // Найсвіжіша зверху: відмічають одразу після зустрічі, і потрібна майже
  // завжди саме вона.
  const sorted = [...gatherings].sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  return (
    <main className="mx-auto flex max-w-md flex-col gap-3 p-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-[22px] font-light">Зустрічі</h1>
        {groups.length > 0 && !creating && (
          <button
            type="button"
            onClick={() => {
              tap();
              setCreating(true);
            }}
            className="border-line text-hint h-9 rounded-full border px-3.5 text-[12.5px]"
          >
            + зустріч
          </button>
        )}
      </header>

      {creating && (
        <NewGathering
          groups={groups}
          knownTypeId={sorted[0]?.typeId ?? null}
          onCreated={onPick}
          onCancel={() => setCreating(false)}
        />
      )}

      {gatherings.length === 0 && !creating && (
        <p className="text-hint py-8 text-center text-[14px] leading-relaxed">
          Зустрічей за останні тижні немає
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {sorted.map((gathering) => (
          <li key={gathering.id}>
            <button
              type="button"
              onClick={() => onPick(gathering)}
              className="bg-section border-line flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-[15px]">
                  {gathering.homeGroup?.name ?? gathering.type?.name ?? 'Зустріч'}
                </span>
                <span className="text-hint text-[12.5px]">{when(gathering.startsAt)}</span>
              </span>
              <Mark gathering={gathering} />
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
};

/** Відмічена зустріч чи ні — головне, що треба побачити в списку з першого погляду. */
const Mark = ({ gathering }: { gathering: Gathering }) => {
  const marked = (gathering._count?.attendances ?? 0) > 0;

  return marked ? (
    <span className="text-hint shrink-0 text-[12.5px] tabular-nums">
      було {gathering.presentCount ?? 0}
    </span>
  ) : (
    <span className="bg-brand text-brand-ink shrink-0 rounded-full px-3 py-1.5 text-[12.5px]">
      відмітити
    </span>
  );
};

const Message = ({ text }: { text: string }) => (
  <main className="flex h-full items-center justify-center p-8">
    <p className="text-hint text-center text-[14px] leading-relaxed">{text}</p>
  </main>
);

const shiftDays = (date: Date, days: number): Date => {
  const shifted = new Date(date);

  shifted.setDate(shifted.getDate() + days);

  return shifted;
};

const day = (date: Date): string => date.toISOString().slice(0, 10);

const when = (iso: string): string =>
  new Date(iso).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' });
