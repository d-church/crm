/**
 * Те, чим ми користуємося з Telegram WebApp — і нічого більше.
 *
 * Офіційний SDK важить більше, ніж уся решта застосунку, а потрібні з нього
 * десяток полів і пʼять методів. Застосунок відкривають з телефона в підвалі,
 * тож кожен кілобайт тут має бути заслужений.
 *
 * Усе написане так, щоб працювати й поза телеграмом: у браузері на компʼютері
 * `window.Telegram` просто немає, і розробляти стало б неможливо.
 */
type ThemeParams = {
  bg_color?: string;
  text_color?: string;
  hint_color?: string;
  secondary_bg_color?: string;
};

type MainButton = {
  setText: (text: string) => void;
  show: () => void;
  hide: () => void;
  enable: () => void;
  disable: () => void;
  showProgress: (leaveActive?: boolean) => void;
  hideProgress: () => void;
  onClick: (handler: () => void) => void;
  offClick: (handler: () => void) => void;
};

type HapticFeedback = {
  impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
  notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
};

type WebApp = {
  initData: string;
  colorScheme: 'light' | 'dark';
  themeParams: ThemeParams;
  MainButton: MainButton;
  BackButton: { show: () => void; hide: () => void; onClick: (h: () => void) => void };
  HapticFeedback?: HapticFeedback;
  ready: () => void;
  expand: () => void;
  close: () => void;
  disableVerticalSwipes?: () => void;
  enableClosingConfirmation?: () => void;
  disableClosingConfirmation?: () => void;
};

declare global {
  interface Window {
    Telegram?: { WebApp?: WebApp };
  }
}

export const webApp = (): WebApp | null => window.Telegram?.WebApp ?? null;

export const isInsideTelegram = (): boolean => (webApp()?.initData ?? '') !== '';

/**
 * Підготувати вікно.
 *
 * `expand` обовʼязковий: без нього мініап відкривається на півекрана, і список
 * людей доводиться гортати в щілині. `disableVerticalSwipes` рятує від того, що
 * гортання списку згортає застосунок — під час відмічання це просто втрата
 * роботи.
 */
export const prepareWindow = (): void => {
  const app = webApp();

  if (app === null) return;

  app.ready();
  app.expand();
  app.disableVerticalSwipes?.();
};

/**
 * Відгук на дотик.
 *
 * На телефоні без нього незрозуміло, чи влучив по кнопці, і лідер тисне вдруге
 * — а вдруге це вже інша відмітка.
 */
export const tap = (): void => webApp()?.HapticFeedback?.impactOccurred('light');
export const cheer = (): void => webApp()?.HapticFeedback?.notificationOccurred('success');
export const complain = (): void => webApp()?.HapticFeedback?.notificationOccurred('error');

/** Попередити при закритті, поки є незбережене. */
export const guardClosing = (unsaved: boolean): void => {
  const app = webApp();

  if (app === undefined || app === null) return;

  if (unsaved) app.enableClosingConfirmation?.();
  else app.disableClosingConfirmation?.();
};

/**
 * Кольори телеграма як CSS-змінні.
 *
 * Фон і текст беремо з теми користувача — інакше в темній темі застосунок
 * світить білим прямокутником посеред чату. Акценти лишаються брендові: це
 * частина CRM, а не частина телеграма.
 */
export const applyTheme = (): void => {
  const app = webApp();

  if (app === null) return;

  const root = document.documentElement;
  const {
    bg_color: bg,
    text_color: text,
    hint_color: hint,
    secondary_bg_color: second,
  } = app.themeParams;

  if (bg) root.style.setProperty('--tg-bg', bg);
  if (text) root.style.setProperty('--tg-text', text);
  if (hint) root.style.setProperty('--tg-hint', hint);
  if (second) root.style.setProperty('--tg-section', second);

  root.dataset.scheme = app.colorScheme;
};
