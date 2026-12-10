const dateTimeFormatter = new Intl.DateTimeFormat('uk-UA', {
  day: '2-digit',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const dateFormatter = new Intl.DateTimeFormat('uk-UA', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export const formatDateTime = (value: string | Date) => dateTimeFormatter.format(new Date(value));

export const formatDate = (value: string | Date) => dateFormatter.format(new Date(value));

type NamedPerson = {
  firstName: string;
  lastName: string;
};

export const getFullName = ({ firstName, lastName }: NamedPerson) =>
  [firstName, lastName].filter(Boolean).join(' ');

export const getInitials = (name: string | NamedPerson) => {
  const fullName = typeof name === 'string' ? name : getFullName(name);

  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
};

const dayMonthFormatter = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit' });

/** "24.08" — the compact form the people table uses for the last meeting. */
export const formatDayMonth = (value: string | Date) => dayMonthFormatter.format(new Date(value));

export const getAge = (birthDate: string | null): number | null => {
  if (!birthDate) return null;

  const born = new Date(birthDate);
  if (Number.isNaN(born.getTime())) return null;

  const now = new Date();
  const age = now.getFullYear() - born.getFullYear();
  const hadBirthday =
    now.getMonth() > born.getMonth() ||
    (now.getMonth() === born.getMonth() && now.getDate() >= born.getDate());

  return hadBirthday ? age : age - 1;
};

/**
 * "1998-05-05" for `<input type="date">`. Dates come back from the API as
 * UTC-midnight ISO strings, so the first 10 characters are already the right
 * day — parsing them would risk a timezone shift.
 */
export const toDateInputValue = (value: string | null) => value?.slice(0, 10) ?? '';

/**
 * Телефон для читання очима: `+380960012062` → `+380 96 001 20 62`.
 *
 * У базі номер лежить одним рядком без пробілів — так його однозначно
 * порівнювати й віддавати в `tel:`. Але суцільні тринадцять символів людина
 * читає гірше, ніж той самий номер групами, тому показуємо розбитим.
 * Усе, що не українська мобілка, лишаємо як є: правил для нього ми не знаємо.
 */
export const formatPhone = (value: string): string => {
  const match = /^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(value);

  return match === null ? value : `+380 ${match[1]} ${match[2]} ${match[3]} ${match[4]}`;
};
