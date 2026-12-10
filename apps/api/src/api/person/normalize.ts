/**
 * Приведення полів картки до одного вигляду.
 *
 * Правило тут одне й воно важливіше за всі окремі: **нічого не губимо**. Якщо
 * значення не розпізналося, повертаємо його як є, тільки без зайвих пробілів.
 * Телефон із девʼятьма цифрами не вгадуємо й не викидаємо — лишаємо людині.
 *
 * Ті самі правила продубльовані в міграції `20261210_normalize_person_data`,
 * яка одноразово чистить уже введене. Змінюєш правило тут — памʼятай, що стара
 * міграція лишається з тим, що було на момент її написання, і це нормально:
 * вона вже відпрацювала.
 */

/**
 * Апостроф зводимо до ASCII `'`, а не до типографського `ʼ`.
 *
 * Пошук іде звичайним ILIKE по колонці, без функцій, інакше злетів би індекс.
 * Тому в базі має лежати рівно той символ, який людина натискає на клавіатурі,
 * — інакше «Кам'янка» не знайде «Камʼянку». Варіанти з запиту зводяться сюди ж,
 * див. `normalizeSearchText` у фільтрі.
 */
const APOSTROPHES = /[’ʼ´`‘]/g;

/** `\s` у JS ловить і нерозривний пробіл, який приїжджає з копіпасту. */
const SPACES = /\s+/g;

/** Загальне для всіх текстових полів: краї, подвійні пробіли, апостроф. */
const tidy = (value: string): string => value.replace(APOSTROPHES, "'").replace(SPACES, ' ').trim();

/** Порожній рядок після чистки означає «нічого не ввели», а не «ввели пусте». */
const orNull = (value: string): string | null => (value === '' ? null : value);

/**
 * Телефон у вигляді `+380XXXXXXXXX`.
 *
 * У базі лежать `0960012062`, `096 0012062` і `+380 98 407 21 74` — три записи
 * того самого номера, які не збігаються ні в пошуку, ні при звірці дублів.
 * Канонічна форма одна, і це E.164: з нею номер однозначний і придатний і для
 * посилання `tel:`, і для розсилки.
 *
 * Міжнародні номери (не 380) не чіпаємо взагалі: правил для них ми не знаємо.
 */
export const normalizePhone = (value: string): string | null => {
  const text = tidy(value);

  if (text === '') return null;

  const digits = text.replace(/\D/g, '');

  // 0XXXXXXXXX — як диктують і як записує більшість.
  if (/^0\d{9}$/.test(digits)) return `+38${digits}`;
  // 380XXXXXXXXX — з кодом країни, але без плюса.
  if (/^380\d{9}$/.test(digits)) return `+${digits}`;
  // 80XXXXXXXXX — старий формат із вісімкою міжміського виходу.
  if (/^80\d{9}$/.test(digits)) return `+3${digits}`;

  // Решта — або міжнародний, або зламаний. Лишаємо як ввели: вгадувати номер
  // телефону реальної людини ми не маємо права.
  return text;
};

/** Чи номер уже в канонічній формі — для звітів і перевірок. */
export const isCanonicalPhone = (value: string): boolean => /^\+380\d{9}$/.test(value);

/**
 * Імʼя та прізвище.
 *
 * Регістр не чіпаємо: у прізвищах бувають законні великі літери всередині, а
 * «виправлення» на Title Case зіпсувало б їх мовчки.
 */
export const normalizeName = (value: string): string => tidy(value);

/** Те саме, але для прізвища: порожнє означає «не знаємо». */
export const normalizeOptionalName = (value: string): string | null => orNull(tidy(value));

/**
 * Тип населеного пункту, який в імпорті приклеївся до назви.
 *
 * Крапка обовʼязкова: без неї `с` зʼїдає першу літеру «Суховолі» й «Самбора».
 * Виняток — `смт`, яке трапляється і без крапки, але трьома літерами воно
 * однозначне.
 */
const SETTLEMENT_PREFIX = /^(?:(?:с|м|сел|сщ)\.\s*|смт\.?\s+)/i;

/**
 * Місто чи село.
 *
 * `с.Суховоля`, `с. Суховоля` і `Суховоля` — одне село, записане трьома
 * способами, і в списку воно тричі. Префікс прибираємо: тип населеного пункту
 * — не частина назви, а область із районом і так поруч у своїх полях.
 */
export const normalizeCity = (value: string): string | null =>
  orNull(tidy(value).replace(SETTLEMENT_PREFIX, ''));

/** Назва вулиці без типу: `вул`, `вул.`, `вулиця`, `ул` — усе це одне. */
const STREET_PREFIX = /^(вул|вулиця|ул|улица)\.?\s*/i;

/**
 * Адреса в межах населеного пункту: `вул. Назва 12/80`.
 *
 * Зараз це `вул.Сихівська 5`, `вул Шухевича 20/7`, `вул. Явірна, 31` і просто
 * `Садова` — чотири способи записати те саме. Зводимо до одного: тип вулиці з
 * крапкою й пробілом, номер через пробіл, квартира через скісну.
 *
 * Проспекти й площі лишаємо як є: їх у даних одиниці, а правило для них
 * відрізняється, і помилитися тут дорожче, ніж не чіпати.
 */
export const normalizeAddress = (value: string): string | null => {
  const text = tidy(value);

  if (text === '') return null;

  const withoutPrefix = text.replace(STREET_PREFIX, '');

  // Нічого не відрізали й починається не з «вул» — це проспект, площа або
  // щось, чого ми не знаємо. Чіпаємо тільки пробіли.
  if (withoutPrefix === text && !/^вул/i.test(text)) return text;

  return `вул. ${withoutPrefix
    // «Явірна, 31» → «Явірна 31»: кома перед номером нічого не додає.
    .replace(/\s*,\s*(?=\d)/g, ' ')
    // «20 В» → «20В»: літера корпусу належить номеру, а не стоїть окремо.
    .replace(/(\d)\s+([А-Яа-яЇїІіЄєҐґA-Za-z])(?=\W|$)/g, '$1$2')
    // «17В / 202» → «17В/202».
    .replace(/\s*\/\s*/g, '/')
    .trim()}`;
};

/** `обл.`, `область` — тип, а не назва. */
const REGION_SUFFIX = /\s*(обл\.?|область)$/i;

/**
 * Область — самою назвою: `Львівська`, не `Львівська обл.`.
 *
 * Обидві форми лежать поруч (29 і 24 картки) і в будь-якому групуванні дають
 * два рядки замість одного. Тип приписує інтерфейс, коли треба його показати.
 */
export const normalizeRegion = (value: string): string | null =>
  orNull(tidy(value).replace(REGION_SUFFIX, '').trim());

/** `р-н`, `район` — те саме, що «обл.» для області. */
const DISTRICT_SUFFIX = /\s*(р-?н\.?|район)$/i;

/** Район — самою назвою, з тієї самої причини, що й область. */
export const normalizeDistrict = (value: string): string | null =>
  orNull(tidy(value).replace(DISTRICT_SUFFIX, '').trim());

/** Пошта — у нижньому регістрі: адреса листа від регістру не залежить. */
export const normalizeEmail = (value: string): string | null => orNull(tidy(value).toLowerCase());

/** Індекс — пʼять цифр. Усе інше лишаємо людині, бо це вже не індекс. */
export const normalizePostalCode = (value: string): string | null => {
  const text = tidy(value);

  if (text === '') return null;

  const digits = text.replace(/\D/g, '');

  return digits.length === 5 ? digits : text;
};

/** Текст, який людина набрала в пошук: апостроф зводимо так само, як у базі. */
export const normalizeSearchText = (value: string): string => value.replace(APOSTROPHES, "'");

type PersonTextFields = {
  // `string | null`, бо редагування надсилає поля як optional-nullable, хоч
  // колонка імені й NOT NULL. Вужчий тип тут ламає висновок типу на виклику.
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  homePhone?: string | null;
  workPhone?: string | null;
  email?: string | null;
  city?: string | null;
  address?: string | null;
  district?: string | null;
  region?: string | null;
  postalCode?: string | null;
};

/** Поле не чіпаємо, якщо його не надіслали: `undefined` ≠ «очистити». */
const mapField = <T>(value: T | null | undefined, map: (text: string) => T | null) =>
  value === undefined ? {} : { value: value === null || value === '' ? null : map(String(value)) };

/**
 * Єдине місце, крізь яке проходить запис картки.
 *
 * Разова чистка без цього протримається тиждень: форма приймає будь-який
 * рядок, і наступний же номер ляже в базу так, як його набрали.
 */
export const normalizePersonFields = <T extends PersonTextFields>(fields: T): T => {
  const normalized: Record<string, unknown> = { ...fields };
  const rules: [keyof PersonTextFields, (text: string) => string | null][] = [
    ['firstName', normalizeName],
    ['lastName', normalizeOptionalName],
    ['phone', normalizePhone],
    ['homePhone', normalizePhone],
    ['workPhone', normalizePhone],
    ['email', normalizeEmail],
    ['city', normalizeCity],
    ['address', normalizeAddress],
    ['district', normalizeDistrict],
    ['region', normalizeRegion],
    ['postalCode', normalizePostalCode],
  ];

  for (const [field, map] of rules) {
    const mapped = mapField(fields[field], map);

    if ('value' in mapped) normalized[field] = mapped.value;
  }

  // Імʼя — колонка NOT NULL: порожнім його не лишаємо навіть теоретично.
  if (typeof normalized.firstName === 'string' && normalized.firstName === '') {
    normalized.firstName = fields.firstName;
  }

  return normalized as T;
};
