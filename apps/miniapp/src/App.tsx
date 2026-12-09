import { useCallback, useEffect, useState } from 'react';

import { api, ApiError, hasTokens, login } from './api';
import { Marking } from './Marking';
import { isInsideTelegram } from './telegram';
import type { Gathering } from './types';

/**
 * Маршрутизації тут немає навмисно.
 *
 * Екранів два: список найближчих зустрічей і відмічання однієї з них. Бібліотека
 * роутера коштувала б більше, ніж уся ця логіка, а історію браузера в телеграмі
 * однаково веде сам телеграм своєю кнопкою «назад».
 */
type Screen = { name: 'list' } | { name: 'marking'; gathering: Gathering };

/** Скільки днів назад і вперед шукаємо зустрічі. */
const PAST_DAYS = 21;
const AHEAD_DAYS = 7;

export const App = () => {
  const [ready, setReady] = useState(hasTokens());
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'list' });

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

  // Тільки для тих, хто ще не заходив: у кого токени вже є, той працює далі
  // навіть коли скрипт телеграма цього разу не доїхав.
  if (!ready && !insideTelegram) return <Message text="Застосунок відкривається з телеграма" />;
  if (error !== null) return <Message text={error} />;
  if (!ready) return <Message text="Заходимо…" />;

  if (screen.name === 'marking') {
    return (
      <Marking gathering={screen.gathering} onDone={() => setScreen({ name: 'list' })} />
    );
  }

  return <GatheringList onPick={(gathering) => setScreen({ name: 'marking', gathering })} />;
};

const GatheringList = ({ onPick }: { onPick: (gathering: Gathering) => void }) => {
  const [gatherings, setGatherings] = useState<Gathering[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  if (gatherings.length === 0) {
    return <Message text="Зустрічей домашніх груп за останні тижні немає" />;
  }

  // Найсвіжіша зверху: відмічають одразу після зустрічі, і потрібна майже
  // завжди саме вона.
  const sorted = [...gatherings].sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  return (
    <main className="mx-auto flex max-w-md flex-col gap-3 p-4">
      <h1 className="text-[22px] font-light">Зустрічі</h1>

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
                  {gathering.homeGroup?.name ?? gathering.type.name}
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

const day = (date: Date): string => date.toISOString().slice(0, 10);

const shiftDays = (date: Date, days: number): Date =>
  new Date(date.getTime() + days * 24 * 60 * 60 * 1000);

const when = (iso: string): string =>
  new Date(iso).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' });
