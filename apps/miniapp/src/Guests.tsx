import { useCallback, useEffect, useReducer, useState } from 'react';

import { api, ApiError } from './api';
import { cheer, complain, tap } from './telegram';
import { personName, type Gender, type Guest } from './types';

/**
 * Гості зустрічі.
 *
 * Тут, на відміну від відміток, кожна дія йде на сервер одразу. Гість — це
 * окремий рядок відвідуваності, а не частина списку групи, і відкладати його до
 * «Зберегти» означало б тримати в голові дві різні купи незбереженого.
 */
const MIN_QUERY = 2;
const DEBOUNCE_MS = 250;

export const Guests = ({
  gatheringId,
  onPersonJoined,
}: {
  gatheringId: string;
  /** Новенький стає учасником групи, а не гостем: список групи треба перечитати. */
  onPersonJoined: () => void;
}) => {
  const [guests, setGuests] = useState<Guest[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Лічильник перезавантажень: додали чи завели людину — просто крутимо його,
  // а список перечитує той самий ефект, що й при відкритті.
  const [version, reload] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    api
      .get<Guest[]>(`/gatherings/${gatheringId}/guests`)
      .then(setGuests)
      .catch((cause: unknown) =>
        setError(cause instanceof ApiError ? cause.message : 'Не вдалося завантажити гостей'),
      );
  }, [gatheringId, version]);

  const onRemove = useCallback(
    async (guest: Guest) => {
      tap();

      try {
        await api.del(`/gatherings/${gatheringId}/guests/${guest.id}`);
        setGuests((current) => (current ?? []).filter(({ id }) => id !== guest.id));
      } catch (cause: unknown) {
        complain();
        setError(cause instanceof ApiError ? cause.message : 'Не вдалося прибрати гостя');
      }
    },
    [gatheringId],
  );

  const onAdded = useCallback(() => {
    setAdding(false);
    setCreating(false);
    setError(null);
    cheer();
    reload();
  }, [reload]);

  if (guests === null && error === null) return null;

  return (
    <section className="flex flex-col gap-2 pt-2">
      <header className="flex items-center justify-between">
        <h2 className="text-hint text-[12.5px]">Гості</h2>
        {adding || creating ? null : (
          <button
            type="button"
            onClick={() => {
              tap();
              setAdding(true);
            }}
            className="border-line text-hint h-8 rounded-full border px-3 text-[12px]"
          >
            + дописати
          </button>
        )}
      </header>

      {error === null ? null : <p className="text-warn text-[12.5px] leading-relaxed">{error}</p>}

      {(guests ?? []).length === 0 && !adding && !creating ? (
        <p className="text-hint/60 text-[12.5px]">Нікого стороннього не було</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {(guests ?? []).map((guest) => (
            <li
              key={guest.id}
              className="bg-section border-line flex items-center gap-3 rounded-xl border py-1.5 pr-1.5 pl-4"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[15px]">{personName(guest)}</span>
                {guest.homeGroupName === null ? null : (
                  <span className="text-hint truncate text-[11.5px]">{guest.homeGroupName}</span>
                )}
              </span>
              <button
                type="button"
                aria-label={`Прибрати ${personName(guest)}`}
                onClick={() => void onRemove(guest)}
                className="border-line text-hint/60 grid size-11 shrink-0 place-items-center rounded-full border text-[17px]"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <GuestSearch
          gatheringId={gatheringId}
          onAdded={onAdded}
          onCreate={() => {
            setAdding(false);
            setCreating(true);
          }}
          onCancel={() => setAdding(false)}
        />
      )}

      {creating && (
        <NewcomerForm
          gatheringId={gatheringId}
          onCreated={() => {
            onAdded();
            onPersonJoined();
          }}
          onCancel={() => setCreating(false)}
        />
      )}
    </section>
  );
};

/** Пошук серед людей зі спільнот цієї групи. */
const GuestSearch = ({
  gatheringId,
  onAdded,
  onCreate,
  onCancel,
}: {
  gatheringId: string;
  onAdded: () => void;
  onCreate: () => void;
  onCancel: () => void;
}) => {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Guest[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();

    if (trimmed.length < MIN_QUERY) return;

    // Лідер друкує на ходу: без паузи кожна літера — це запит, а мережа тут
    // і так ледве дихає.
    const timer = setTimeout(() => {
      api
        .get<Guest[]>(`/gatherings/${gatheringId}/guests/search?q=${encodeURIComponent(trimmed)}`)
        .then(setFound)
        .catch(() => setFound([]));
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [query, gatheringId]);

  const onPick = async (guest: Guest) => {
    if (busy) return;

    tap();
    setBusy(true);

    try {
      await api.post(`/gatherings/${gatheringId}/guests`, { personIds: [guest.id] });
      onAdded();
    } catch {
      complain();
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <input
        type="text"
        value={query}
        autoFocus
        placeholder="Імʼя або прізвище"
        onChange={(event) => {
          setQuery(event.target.value);

          // Стерли запит — старі знахідки мають зникнути одразу, а не висіти
          // до відповіді наступного пошуку.
          if (event.target.value.trim().length < MIN_QUERY) setFound([]);
        }}
        className="border-line bg-section h-12 rounded-xl border px-4 text-[15px] outline-none"
      />

      <ul className="flex flex-col gap-1.5">
        {found.map((guest) => (
          <li key={guest.id}>
            <button
              type="button"
              onClick={() => void onPick(guest)}
              disabled={busy}
              className="bg-section border-line flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 py-2 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px]">{personName(guest)}</span>
                {guest.homeGroupName === null ? null : (
                  <span className="text-hint block truncate text-[11.5px]">
                    {guest.homeGroupName}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {/*
        Кнопка «завести» стоїть завжди, а не лише коли пошук порожній: збіг за
        прізвищем ще не означає, що це та сама людина, і лідер не має через це
        дописувати чужого.
      */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCreate}
          className="border-line text-hint h-11 flex-1 rounded-xl border text-[13px]"
        >
          Немає в списку — завести
        </button>
        <button type="button" onClick={onCancel} className="text-hint/60 h-11 px-3 text-[13px]">
          Скасувати
        </button>
      </div>
    </div>
  );
};

/** Новенький, якого в базі ще немає. Полів мінімум — заповнюється посеред зустрічі. */
const NewcomerForm = ({
  gatheringId,
  onCreated,
  onCancel,
}: {
  gatheringId: string;
  onCreated: () => void;
  onCancel: () => void;
}) => {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [gender, setGender] = useState<Gender | null>(null);
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = firstName.trim() !== '' && gender !== null;

  const onSubmit = async () => {
    if (!ready || saving) return;

    tap();
    setSaving(true);
    setError(null);

    try {
      await api.post(`/gatherings/${gatheringId}/guests/new`, {
        firstName: firstName.trim(),
        ...(lastName.trim() === '' ? {} : { lastName: lastName.trim() }),
        gender,
        ...(phone.trim() === '' ? {} : { phone: phone.trim() }),
      });
      onCreated();
    } catch (cause: unknown) {
      complain();
      setError(cause instanceof ApiError ? cause.message : 'Не вдалося завести людину');
      setSaving(false);
    }
  };

  return (
    <div className="border-line flex flex-col gap-2 rounded-xl border p-3">
      <input
        type="text"
        value={firstName}
        autoFocus
        placeholder="Імʼя"
        onChange={(event) => setFirstName(event.target.value)}
        className="border-line bg-section h-12 rounded-xl border px-4 text-[15px] outline-none"
      />
      <input
        type="text"
        value={lastName}
        placeholder="Прізвище — якщо знаєте"
        onChange={(event) => setLastName(event.target.value)}
        className="border-line bg-section h-12 rounded-xl border px-4 text-[15px] outline-none"
      />

      <div className="flex gap-2">
        {(['MALE', 'FEMALE'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={gender === value}
            onClick={() => {
              tap();
              setGender(value);
            }}
            className={[
              'h-11 flex-1 rounded-xl border text-[14px]',
              gender === value ? 'bg-brand text-brand-ink border-brand' : 'border-line text-hint',
            ].join(' ')}
          >
            {value === 'MALE' ? 'хлопець' : 'дівчина'}
          </button>
        ))}
      </div>

      <input
        type="tel"
        inputMode="tel"
        value={phone}
        placeholder="Телефон — якщо дав"
        onChange={(event) => setPhone(event.target.value)}
        className="border-line bg-section h-12 rounded-xl border px-4 text-[15px] outline-none"
      />

      {error === null ? null : <p className="text-warn text-[12.5px]">{error}</p>}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void onSubmit()}
          disabled={!ready || saving}
          className="bg-brand text-brand-ink h-11 flex-1 rounded-xl text-[14px] disabled:opacity-50"
        >
          {saving ? 'Заводимо…' : 'Завести й відмітити'}
        </button>
        <button type="button" onClick={onCancel} className="text-hint/60 h-11 px-3 text-[13px]">
          Скасувати
        </button>
      </div>
    </div>
  );
};
