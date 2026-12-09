import { z } from 'zod';

import { UserRole } from '@/services';

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  SUPERADMIN: 'Суперадмін',
  ADMIN: 'Адміністратор',
  LEADER: 'Лідер',
  CONNECT: 'Конект',
  PASTOR: 'Пастор',
};

/** Що саме роль дозволяє — підказка під галочкою в адмінці. */
export const USER_ROLE_HINTS: Record<UserRole, string> = {
  SUPERADMIN: 'Уся система: користувачі, доступи, довідники, чистка журналу',
  ADMIN: 'Веде реєстр: створює людей, переставляє в структурі, призначає попечителів',
  LEADER: 'Веде свої команди: командний шар учасників',
  CONNECT: 'Заводить нових людей у свою спільноту і веде їх до передачі далі',
  PASTOR: 'Відкриває пасторський шар по всіх, кого видно. Нікого до видимих не додає',
};

export const USER_ROLES: UserRole[] = [
  UserRole.SUPERADMIN,
  UserRole.ADMIN,
  UserRole.PASTOR,
  UserRole.LEADER,
  UserRole.CONNECT,
];

type RoleBearer = { role?: UserRole; roles?: UserRole[] };

/**
 * Ролі користувача від старшої до молодшої.
 *
 * Порядок беремо з `USER_ROLES`, щоб підпис не стрибав від того, у якому
 * порядку ролі лягли в базу. `role` — старе поле на одне значення; читаємо
 * його, лише поки набір порожній, інакше нових ролей ніде не видно.
 */
const ownRoles = ({ role, roles }: RoleBearer): UserRole[] => {
  const own = roles?.length ? roles : role ? [role] : [];

  return USER_ROLES.filter((value) => own.includes(value));
};

/**
 * Чим підписати користувача там, де є місце на рядок: ролі — набір, і лідер
 * домашки цілком може служити ще й у конекті.
 */
export const userRolesLabel = (user: RoleBearer): string => {
  const ordered = ownRoles(user);

  if (ordered.length === 0) return 'Без ролей';

  return ordered.map((value) => USER_ROLE_LABELS[value]).join(' · ');
};

/**
 * Те саме для вузьких місць — підпис під іменем у сайдбарі. Половина акаунтів
 * має дві-три ролі, і перелік там обривався б на півслові; старша роль каже
 * про людину найбільше, а решту видно в профілі.
 */
export const userTopRoleLabel = (user: RoleBearer): string => {
  const [top] = ownRoles(user);

  return top ? USER_ROLE_LABELS[top] : 'Без ролей';
};

export const createUserSchema = z
  .object({
    firstName: z.string().trim().min(2, 'Мінімум 2 символи').max(20, 'Максимум 20 символів'),
    lastName: z.string().trim().min(2, 'Мінімум 2 символи').max(20, 'Максимум 20 символів'),
    email: z.string().trim().email('Некоректний email'),
    password: z.string().min(8, 'Мінімум 8 символів'),
    confirmPassword: z.string().min(8, 'Мінімум 8 символів'),
    role: z.enum([UserRole.ADMIN, UserRole.SUPERADMIN]),
  })
  .refine(({ password, confirmPassword }) => password === confirmPassword, {
    message: 'Паролі не збігаються',
    path: ['confirmPassword'],
  });

export type CreateUserValues = z.infer<typeof createUserSchema>;
