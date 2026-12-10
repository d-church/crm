import { useEffect, useState } from 'react';

import { api, ApiError } from './api';
import { complain, tap } from './telegram';
import type { Gathering, GroupSummary } from './types';

/**
 * Створити зустріч просто з телефона.
 *
 * Без цього вся зручність мініапу впирається в те, що зустрічі хтось має
 * завести в CRM з компʼютера. Лідер, який провів групу в пʼятницю ввечері, не
 * сяде за ноутбук — він або відмітить з телефона, або не відмітить узагалі.
 *
 * Вид зібрання не питаємо: беремо той, яким ця група користується. Для лідера
 * це не вибір, а зайвий крок — його група збирається одним і тим самим видом.
 */
const HOME_GROUP_HINT = 'домашн';

export const NewGathering = ({
  groups,
  knownTypeId,
  onCreated,
  onCancel,
}: {
  groups: GroupSummary[];
  knownTypeId: string | null;
  onCreated: (gathering: Gathering) => void;
  onCancel: () => void;
}) => {
  const [groupId, setGroupId] = useState(groups[0]?.id ?? '');
  const [date, setDate] = useState(today());
  const [typeId, setTypeId] = useState(knownTypeId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Довідник питаємо лише тоді, коли підказки з наявних зустрічей немає —
  // тобто в групи, яка збирається вперше.
  useEffect(() => {
    if (typeId !== null) return;

    api
      .get<{ id: string; name: string }[]>('/gathering-types')
      .then((types) => {
        const home = types.find(({ name }) => name.toLowerCase().includes(HOME_GROUP_HINT));

        setTypeId(home?.id ?? types[0]?.id ?? null);
      })
      .catch(() => setError('Не вдалося дізнатися вид зібрання'));
  }, [typeId]);

  const onSubmit = async () => {
    if (saving || typeId === null || groupId === '') return;

    tap();
    setSaving(true);
    setError(null);

    try {
      // Час ставимо вечірній: групи збираються ввечері, а точна година тут
      // нікому не потрібна — важлива дата.
      //
      // Відповідь — масив: той самий виклик уміє заводити серію повторюваних
      // зустрічей. Ми просимо одну, тож беремо першу.
      const [created] = await api.post<Gathering[]>('/gatherings', {
        typeId,
        homeGroupId: groupId,
        startsAt: new Date(`${date}T19:00:00`).toISOString(),
      });

      if (created === undefined) throw new ApiError(500, 'Зустріч не створилася');

      onCreated(created);
    } catch (cause: unknown) {
      complain();
      setError(cause instanceof ApiError ? cause.message : 'Не вдалося створити зустріч');
      setSaving(false);
    }
  };

  return (
    <div className="border-line flex flex-col gap-2 rounded-xl border p-3">
      {groups.length > 1 && (
        <select
          value={groupId}
          onChange={(event) => setGroupId(event.target.value)}
          className="border-line bg-section h-12 rounded-xl border px-4 text-[15px] outline-none"
        >
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </select>
      )}

      <input
        type="date"
        value={date}
        max={today()}
        onChange={(event) => setDate(event.target.value)}
        className="border-line bg-section h-12 rounded-xl border px-4 text-[15px] outline-none"
      />

      {error === null ? null : <p className="text-warn text-[12.5px]">{error}</p>}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void onSubmit()}
          disabled={saving || typeId === null}
          className="bg-brand text-brand-ink h-11 flex-1 rounded-xl text-[14px] disabled:opacity-50"
        >
          {saving ? 'Створюємо…' : 'Створити й відмітити'}
        </button>
        <button type="button" onClick={onCancel} className="text-hint/60 h-11 px-3 text-[13px]">
          Скасувати
        </button>
      </div>
    </div>
  );
};

/** Сьогодні за місцевим часом: `toISOString` зсунув би дату у вечірніх поясах. */
const today = (): string => {
  const now = new Date();

  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
