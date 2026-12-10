/**
 * Налаштування бота.
 *
 * Токен бота — це і ключ до перевірки підпису, і право писати від його імені,
 * тож він живе лише в оточенні сервера. На клієнт він не потрапляє ніколи й ні
 * в якому вигляді: мініапу він не потрібен, йому досить сирого `initData`.
 *
 * Читаємо під час виклику, а не при завантаженні модуля: `load-env` на той час
 * уже відпрацював, і тести можуть підставити своє.
 */
const required = (name: string): string => {
  const value = process.env[name];

  if (value === undefined || value.trim() === '') {
    throw new Error(`${name} не задано — без нього телеграм-вхід не працює`);
  }

  return value.trim();
};

export const getBotToken = () => required('TELEGRAM_BOT_TOKEN');

/** Без @ — із нього збирається посилання `t.me/<username>?start=…`. */
export const getBotUsername = () => required('TELEGRAM_BOT_USERNAME').replace(/^@/, '');

/**
 * Спільний секрет вебхука. Телеграм надсилає його заголовком
 * `X-Telegram-Bot-Api-Secret-Token`, і це єдине, що відрізняє справжній апдейт
 * від будь-кого, хто вгадав адресу.
 */
export const getWebhookSecret = () => required('TELEGRAM_WEBHOOK_SECRET');

/** Де відкривається мініап. Один рядок на всіх, хто кладе кнопку в повідомлення. */
export const MINI_APP_PATH = '/tg';

export const getMiniAppUrl = (): string =>
  `${(process.env.APP_PUBLIC_URL ?? '').replace(/\/$/, '')}${MINI_APP_PATH}`;

/** Чи налаштований бот узагалі: без цього маршрути бота не реєструємо. */
export const isTelegramConfigured = (): boolean =>
  ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'TELEGRAM_WEBHOOK_SECRET'].every(
    (name) => (process.env[name] ?? '').trim() !== '',
  );
