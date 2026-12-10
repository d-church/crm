import { webApp } from './telegram';

/**
 * HTTP без бібліотеки.
 *
 * Запитів тут десяток, і всі однакові: взяти токен, сходити, розібрати json.
 * Axios важить більше, ніж уся ця логіка, а його перехоплювачі тут нема де
 * застосувати — оновлення токена все одно пишеться руками.
 */
const TOKEN_KEY = 'tg.access';
const REFRESH_KEY = 'tg.refresh';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    // Вбудований вебвʼю з вимкненим сховищем: працюємо без памʼяті між сесіями.
    return null;
  }
};

const write = (key: string, value: string | null): void => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* те саме: без сховища просто входимо щоразу наново */
  }
};

export const setTokens = (tokens: { accessToken: string; refreshToken: string } | null): void => {
  write(TOKEN_KEY, tokens?.accessToken ?? null);
  write(REFRESH_KEY, tokens?.refreshToken ?? null);
};

export const hasTokens = (): boolean => read(TOKEN_KEY) !== null;

/**
 * Вхід: віддаємо серверу сирий `initData` і отримуємо звичайні токени CRM.
 *
 * Рядок саме сирий — підпис рахується з того, що прийшло, і будь-яке
 * переупорядкування полів по дорозі його ламає.
 */
export const login = async (): Promise<void> => {
  const initData = webApp()?.initData ?? '';

  if (initData === '') throw new ApiError(401, 'Відкрийте застосунок з телеграма');

  const tokens = await request<{ accessToken: string; refreshToken: string }>(
    'POST',
    '/telegram/login',
    { initData },
    { anonymous: true },
  );

  setTokens(tokens);
};

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  options: { anonymous?: boolean; retried?: boolean } = {},
): Promise<T> {
  const token = options.anonymous === true ? null : read(TOKEN_KEY);

  const response = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  // Токен живе недовго, а застосунок висить у чаті відкритим годинами. Одна
  // спроба оновитись — і запит повторюється, щоб лідер цього не помітив.
  if (response.status === 401 && options.anonymous !== true && options.retried !== true) {
    if (await refresh()) return request<T>(method, path, body, { ...options, retried: true });
  }

  if (!response.ok) throw new ApiError(response.status, await messageOf(response));

  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

const refresh = async (): Promise<boolean> => {
  const refreshToken = read(REFRESH_KEY);

  if (refreshToken === null) return false;

  try {
    const tokens = await request<{ accessToken: string; refreshToken: string }>(
      'POST',
      '/auth/refresh',
      { refreshToken },
      { anonymous: true },
    );

    setTokens(tokens);

    return true;
  } catch {
    setTokens(null);

    return false;
  }
};

const messageOf = async (response: Response): Promise<string> => {
  try {
    const body = (await response.json()) as { message?: string | string[] };
    const message = Array.isArray(body.message) ? body.message[0] : body.message;

    return message ?? `Помилка ${response.status}`;
  } catch {
    return `Помилка ${response.status}`;
  }
};
