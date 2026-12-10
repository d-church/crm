import { useEffect, useState } from 'react';

import { api, ApiError } from './api';
import { plural } from './plural';
import { personName, type GroupAttendance } from './types';

/**
 * «Мої люди» — хто ходить, а хто зникає.
 *
 * Сітку з крапочок сюди не переносимо. На телефоні вона перетворюється на
 * шахівницю, яку не прочитати, а головна користь від неї — одна фраза на
 * людину, і саме її сервер уже й повертає у «потребують уваги».
 *
 * Тому порядок перевернутий проти CRM: спершу ті, через кого треба подзвонити,
 * і лише потім усі інші.
 */
const DEPTH = 8;

export const People = ({ groupId, name }: { groupId: string; name: string }) => {
  const [data, setData] = useState<GroupAttendance | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<GroupAttendance>(`/home-groups/${groupId}/attendance?depth=${DEPTH}`)
      .then(setData)
      .catch((cause: unknown) =>
        setError(cause instanceof ApiError ? cause.message : 'Не вдалося завантажити'),
      );
  }, [groupId]);

  if (error !== null) return <Note text={error} />;
  if (data === null) return <Note text="Завантажуємо…" />;

  const needAttention = new Set(data.attention.map(({ person }) => person.id));
  const rest = data.rows.filter(({ person }) => !needAttention.has(person.id));

  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 p-4 pb-8">
      <header className="flex flex-col gap-0.5">
        <h1 className="text-[20px] font-light">{name}</h1>
        <span className="text-hint text-[12.5px]">
          {/* Нуль присутніх і відсутність відміток — різні речі: у першому
              випадку група зібралася, і ніхто не прийшов. */}
          {data.summary.counted === 0
            ? 'Відміток ще немає'
            : `Зазвичай приходить ${data.summary.averagePresent} з ${data.summary.people}`}
        </span>
      </header>

      {data.attention.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-warn text-[12.5px]">Потребують уваги</h2>
          <ul className="flex flex-col gap-1.5">
            {data.attention.map(({ person, signal }) => (
              <li
                key={person.id}
                className="border-warn/30 bg-warn/5 flex flex-col gap-0.5 rounded-xl border px-4 py-2.5"
              >
                <span className="text-[15px]">{personName(person)}</span>
                <span className="text-warn text-[12.5px] leading-snug">{signal.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-hint text-[12.5px]">
          {data.attention.length > 0 ? 'Решта' : 'Усі'} · за{' '}
          {data.gatherings.length === 1
            ? 'останню зустріч'
            : `останні ${data.gatherings.length} ${plural(data.gatherings.length, 'зустріч', 'зустрічі', 'зустрічей')}`}
        </h2>
        <ul className="flex flex-col gap-1.5">
          {rest.map(({ person, present, counted }) => (
            <li
              key={person.id}
              className="bg-section border-line flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5"
            >
              <span className="min-w-0 truncate text-[15px]">{personName(person)}</span>
              <span className="text-hint shrink-0 text-[12.5px] tabular-nums">
                {counted === 0 ? '—' : `${present} з ${counted}`}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
};

const Note = ({ text }: { text: string }) => (
  <main className="flex h-full items-center justify-center p-8">
    <p className="text-hint text-center text-[14px]">{text}</p>
  </main>
);
