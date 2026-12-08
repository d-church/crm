import { useState } from 'react';
import { toast } from 'sonner';

import { Button, Input } from '@/components/ui';
import { getApiErrorMessage } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { getPersonName, PersonGender, type GuestChoice } from '@/services';

import { useAddGuests, useCreateNewcomer, useGuestSearch } from './hooks';

const GENDER_LABEL: Record<PersonGender, string> = {
  [PersonGender.MALE]: 'Чоловік',
  [PersonGender.FEMALE]: 'Жінка',
};

/**
 * Завести людину, якої в базі ще немає, просто з зустрічі.
 *
 * Полів мінімум — це заповнюють посеред вечора, а не за столом. Але перевірка
 * на дубль обовʼязкова: імена вводять з голосу, половину без прізвищ, і без
 * підказки «схоже, така вже є» за півроку буде три Дані.
 */
export const NewcomerForm = ({
  gatheringId,
  initialName,
  onDone,
  onCancel,
}: {
  gatheringId: string;
  initialName: string;
  onDone: () => void;
  onCancel: () => void;
}) => {
  const [firstName, setFirstName] = useState(initialName);
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [gender, setGender] = useState<PersonGender | null>(null);

  const { createNewcomer, isPending } = useCreateNewcomer(gatheringId);
  const { addGuests } = useAddGuests(gatheringId);
  // Та сама підказка, що й у пошуку гостей: якщо людина вже є, її треба
  // відмітити, а не заводити вдруге.
  const { data: similar = [] } = useGuestSearch(gatheringId, firstName);

  const submit = async () => {
    if (gender === null) return;

    try {
      const person = await createNewcomer({
        firstName: firstName.trim(),
        ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        gender,
      });

      toast.success(`${getPersonName(person)} заведений і відмічений`);
      onDone();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Не вдалося завести'));
    }
  };

  const pickExisting = async (person: GuestChoice) => {
    try {
      await addGuests([person.id]);
      toast.success(`${getPersonName(person)} — гість цієї зустрічі`);
      onDone();
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Не вдалося дописати'));
    }
  };

  return (
    <div className="border-border-muted mt-2 rounded-lg border p-3">
      <span className="eyebrow text-muted-foreground">Завести людину</span>

      <div className="mt-3 grid gap-3">
        <label className="grid gap-1.5">
          <span className="text-ink-soft text-[12px]">Імʼя</span>
          <Input
            value={firstName}
            autoFocus
            className="h-9 text-[13px]"
            onChange={(event) => setFirstName(event.target.value)}
          />
        </label>

        {similar.length > 0 && (
          <div className="bg-secondary border-border-muted rounded-lg border px-3 py-2.5">
            <span className="text-[12.5px] leading-relaxed">
              Схоже, така людина вже є. Перевірте, перш ніж заводити ще одну.
            </span>
            <div className="mt-2 grid gap-1.5">
              {similar.slice(0, 3).map((person) => (
                <div key={person.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[13px]">
                    {getPersonName(person)}
                  </span>
                  <span className="text-ink-soft text-[11.5px]">
                    {person.homeGroupName ?? 'без групи'}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void pickExisting(person)}
                  >
                    це він
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid gap-1.5">
          <span className="text-ink-soft text-[12px]">Стать</span>
          <div className="flex gap-2">
            {Object.values(PersonGender).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={gender === value}
                onClick={() => setGender(value)}
                className={cn(
                  'h-9 cursor-pointer rounded-full border px-4 text-[12.5px] transition-colors',
                  gender === value
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border-muted text-ink-soft hover:text-foreground',
                )}
              >
                {GENDER_LABEL[value]}
              </button>
            ))}
          </div>
        </div>

        <label className="grid gap-1.5">
          <span className="text-ink-soft text-[12px]">
            Прізвище <span className="text-ink-faint">— якщо знаєте</span>
          </span>
          <Input
            value={lastName}
            className="h-9 text-[13px]"
            onChange={(event) => setLastName(event.target.value)}
          />
        </label>

        <label className="grid gap-1.5">
          <span className="text-ink-soft text-[12px]">
            Телефон <span className="text-ink-faint">— якщо дав</span>
          </span>
          <Input
            value={phone}
            className="h-9 text-[13px]"
            onChange={(event) => setPhone(event.target.value)}
          />
        </label>

        <p className="text-ink-faint text-[12px] leading-relaxed">
          Потрапить у вашу групу як гість, у її спільноту й під вашу опіку. Конект побачить його як
          нову людину церкви.
        </p>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Скасувати
          </Button>
          <Button
            type="button"
            disabled={firstName.trim().length === 0 || gender === null || isPending}
            onClick={() => void submit()}
          >
            {isPending ? 'Заводимо…' : 'Завести й відмітити'}
          </Button>
        </div>
      </div>
    </div>
  );
};
