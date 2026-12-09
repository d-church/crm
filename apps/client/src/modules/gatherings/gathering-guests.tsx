import { Minus, Plus, Search, UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button, Input, Skeleton } from '@/components/ui';
import { getApiErrorMessage } from '@/lib/api-error';
import { getPersonName, type GuestChoice } from '@/services';

import {
  useAddGuests,
  useGuestSearch,
  useGuests,
  useRemoveGuest,
  useUpdateGathering,
} from './hooks';
import { NewcomerForm } from './newcomer-form';

/**
 * Гості на зустрічі.
 *
 * Хто прийшов, але в групі не числиться. Пошук іде по спільнотах самої групи, а
 * не по всій церкві, і віддає лише імʼя й назву групи — картка гостя лідеру не
 * відкривається. На відсоток групи гість не впливає: у знаменнику склад групи.
 *
 * Окремо — лічильник тих, хто без картки в CRM: друзі, яких привели вперше й
 * ще не заводили. Їх рахуємо числом, щоб не вигадувати порожніх карток.
 */
export const GatheringGuests = ({
  gatheringId,
  guestCount,
}: {
  gatheringId: string;
  guestCount: number;
}) => {
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const { data: guests = [], isPending } = useGuests(gatheringId);
  const { data: found = [], isFetching } = useGuestSearch(gatheringId, query);
  const { addGuests } = useAddGuests(gatheringId);
  const { removeGuest } = useRemoveGuest(gatheringId);
  const { updateGathering } = useUpdateGathering(gatheringId);

  const add = async (person: GuestChoice) => {
    try {
      await addGuests([person.id]);
      setQuery('');
      toast.success(`${getPersonName(person)} — гість цієї зустрічі`);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Не вдалося дописати'));
    }
  };

  const drop = async (person: GuestChoice) => {
    try {
      await removeGuest(person.id);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Не вдалося прибрати'));
    }
  };

  const setCount = async (next: number) => {
    try {
      await updateGathering({ guestCount: Math.max(0, next) });
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Не вдалося зберегти'));
    }
  };

  return (
    <section className="bg-card border-border-muted rounded-xl border">
      <div className="border-border-subtle flex items-center justify-between gap-3 border-b px-4 py-3">
        <span className="eyebrow text-muted-foreground">Гості</span>
        <span className="text-ink-soft text-[12.5px] tabular-nums">
          {guests.length + guestCount}
        </span>
      </div>

      <div className="px-4 py-3">
        <div className="relative">
          <Search className="text-ink-faint pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2" />
          <Input
            value={query}
            placeholder="Хто ще був"
            aria-label="Знайти гостя"
            className="h-9 pl-9 text-[13px]"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <span className="text-ink-faint mt-1.5 block text-[11.5px]">
          Шукає в межах спільнот цієї групи, не по всій церкві
        </span>

        {query.trim().length >= 2 && (
          <div className="border-border-muted mt-2 overflow-hidden rounded-lg border">
            {isFetching ? (
              <Skeleton className="h-10" />
            ) : found.length === 0 ? (
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="text-ink-faint text-[12.5px]">Нікого не знайдено</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setCreating(true)}>
                  <UserPlus />
                  Завести
                </Button>
              </div>
            ) : (
              <ul className="divide-border-subtle divide-y">
                {found.map((person) => (
                  <li key={person.id}>
                    <button
                      type="button"
                      onClick={() => void add(person)}
                      className="hover:bg-secondary flex w-full items-baseline justify-between gap-3 px-3 py-2.5 text-left transition-colors"
                    >
                      <span className="text-[13.5px]">{getPersonName(person)}</span>
                      <span className="text-ink-faint text-[11.5px]">
                        {person.homeGroupName ?? 'без групи'}
                      </span>
                    </button>
                  </li>
                ))}
                {/*
                  Тезок у церкві вистачає: знайшлася якась Даня — ще не означає,
                  що це та сама, яка сидить у кімнаті. Без цього рядка лідер,
                  якому пошук щось показав, завести людину вже не може.
                */}
                <li className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <span className="text-ink-faint text-[12.5px]">Нікого з них немає в кімнаті</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCreating(true)}
                  >
                    <UserPlus />
                    Завести
                  </Button>
                </li>
              </ul>
            )}
          </div>
        )}

        {creating && (
          <NewcomerForm
            gatheringId={gatheringId}
            initialName={query.trim()}
            onDone={() => {
              setCreating(false);
              setQuery('');
            }}
            onCancel={() => setCreating(false)}
          />
        )}
      </div>

      {isPending ? (
        <Skeleton className="mx-4 mb-3 h-9" />
      ) : (
        guests.length > 0 && (
          <ul className="flex flex-col gap-1.5 px-4 pb-3">
            {guests.map((person) => (
              <li
                key={person.id}
                className="bg-secondary flex items-center gap-3 rounded-lg px-3 py-2"
              >
                <span className="min-w-0 flex-1 truncate text-[13.5px]">
                  {getPersonName(person)}
                </span>
                <span className="text-ink-soft text-[11.5px]">
                  {person.homeGroupName ?? 'без групи'}
                </span>
                <button
                  type="button"
                  aria-label={`Прибрати гостя: ${getPersonName(person)}`}
                  onClick={() => void drop(person)}
                  className="text-ink-faint hover:text-foreground cursor-pointer transition-colors"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )
      )}

      <div className="border-border-subtle flex items-center justify-between gap-3 border-t px-4 py-3">
        <span className="flex flex-col">
          <span className="text-[13px]">Без картки в CRM</span>
          <span className="text-ink-faint text-[11.5px]">кого ще не заводили</span>
        </span>
        <span className="flex items-center gap-2">
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label="Менше гостей без картки"
            disabled={guestCount === 0}
            onClick={() => void setCount(guestCount - 1)}
          >
            <Minus />
          </Button>
          <span className="min-w-4 text-center text-[15px] tabular-nums">{guestCount}</span>
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label="Більше гостей без картки"
            onClick={() => void setCount(guestCount + 1)}
          >
            <Plus />
          </Button>
        </span>
      </div>
    </section>
  );
};
