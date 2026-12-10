import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Перевірка `initData` — рядка, який телеграм дає мініапу про користувача.
 *
 * Це єдине, що відділяє мініап від «хто завгодно підставив чужий id». Телеграм
 * підписує дані токеном бота, і ключ виводиться у два кроки: спершу з токена
 * роблять секрет під словом `WebAppData`, і вже ним підписують самі дані.
 *
 * На клієнті є `Telegram.WebApp.initDataUnsafe` з тими ж полями — і воно
 * називається unsafe не для краси: підпису там ніхто не перевіряв. Жодне
 * рішення на ньому будувати не можна, сюди приходить сирий рядок.
 */
const SECRET_SALT = 'WebAppData';

/**
 * Скільки живе підписаний рядок.
 *
 * Телеграм не обмежує це сам, тож перехоплений `initData` працював би вічно.
 * П'ять хвилин — достатньо, щоб відкрити застосунок навіть на поганому
 * звʼязку, і замало, щоб користуватися старою копією.
 */
export const INIT_DATA_TTL_SECONDS = 5 * 60;

export type TelegramUser = {
  id: string;
  firstName: string;
  lastName: string | null;
  username: string | null;
};

export type InitDataResult =
  { ok: true; user: TelegramUser; authDate: Date } | { ok: false; reason: InitDataError };

export const InitDataError = {
  MALFORMED: 'MALFORMED',
  BAD_SIGNATURE: 'BAD_SIGNATURE',
  EXPIRED: 'EXPIRED',
  NO_USER: 'NO_USER',
} as const;

export type InitDataError = (typeof InitDataError)[keyof typeof InitDataError];

/**
 * Розбір `initData` вручну, а не через `URLSearchParams`.
 *
 * `URLSearchParams` живе за правилами HTML-форм, а там `+` означає пробіл. У
 * `initData` плюс — звичайний символ: `query_id` телеграма це base64, де плюс
 * цілком буває. Підпис рахується по справжньому значенню, тож варто одного
 * плюса — і хеш не зійдеться ніколи, хоч перевідкривай застосунок до ранку.
 * Помилка підступна саме тим, що з'являється не в усіх і не щоразу.
 *
 * `decodeURIComponent` плюс не чіпає — це рівно те, що треба.
 */
const parseInitData = (initData: string): Map<string, string> | null => {
  const params = new Map<string, string>();

  for (const chunk of initData.split('&')) {
    if (chunk === '') continue;

    const at = chunk.indexOf('=');

    if (at <= 0) return null;

    try {
      params.set(decodeURIComponent(chunk.slice(0, at)), decodeURIComponent(chunk.slice(at + 1)));
    } catch {
      // Битий відсотковий код — рядок зіпсований, далі йти немає сенсу.
      return null;
    }
  }

  return params;
};

export const verifyInitData = (
  initData: string,
  botToken: string,
  now = new Date(),
): InitDataResult => {
  const params = parseInitData(initData);

  if (params === null) return fail(InitDataError.MALFORMED);

  const hash = params.get('hash') ?? null;

  if (hash === null || hash === '') return fail(InitDataError.MALFORMED);

  // `hash` і `signature` у підпис не входять: перший — сам підпис, другий
  // телеграм додає для стороннньої перевірки по Ed25519, і наш HMAC його не бачив.
  const checkString = [...params.entries()]
    .filter(([key]) => key !== 'hash' && key !== 'signature')
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');

  const secret = createHmac('sha256', SECRET_SALT).update(botToken).digest();
  const expected = createHmac('sha256', secret).update(checkString).digest('hex');

  if (!sameHash(hash, expected)) return fail(InitDataError.BAD_SIGNATURE);

  const authDate = Number(params.get('auth_date') ?? '');

  if (!Number.isFinite(authDate) || authDate <= 0) return fail(InitDataError.MALFORMED);

  const age = now.getTime() / 1000 - authDate;

  // Відʼємний вік — годинник клієнта попереду нашого; це не привід відмовляти,
  // але старіший за вікно рядок не приймаємо.
  if (age > INIT_DATA_TTL_SECONDS) return fail(InitDataError.EXPIRED);

  const user = parseUser(params.get('user') ?? null);

  if (user === null) return fail(InitDataError.NO_USER);

  return { ok: true, user, authDate: new Date(authDate * 1000) };
};

/**
 * Порівняння сталого часу: звичайне `===` на рядках виходить на першій різній
 * літері, і за цим часом підпис підбирається побайтово.
 */
const sameHash = (received: string, expected: string): boolean => {
  const a = Buffer.from(received, 'hex');
  const b = Buffer.from(expected, 'hex');

  return a.length === b.length && timingSafeEqual(a, b);
};

const parseUser = (raw: string | null): TelegramUser | null => {
  if (raw === null || raw === '') return null;

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) return null;

  const {
    id,
    first_name: firstName,
    last_name: lastName,
    username,
  } = parsed as Record<string, unknown>;

  // id телеграма — число, яке вже не вміщається в 32 біти й колись перестане
  // вміщатися в безпечне ціле. Тримаємо рядком усюди, включно з базою.
  if (typeof id !== 'number' && typeof id !== 'string') return null;
  if (typeof firstName !== 'string' || firstName === '') return null;

  return {
    id: String(id),
    firstName,
    lastName: typeof lastName === 'string' && lastName !== '' ? lastName : null,
    username: typeof username === 'string' && username !== '' ? username : null,
  };
};

const fail = (reason: InitDataError): InitDataResult => ({ ok: false, reason });
