import { createHmac } from 'node:crypto';

import { InitDataError, verifyInitData } from './init-data';

const BOT_TOKEN = '123456:TEST-TOKEN-NOT-REAL';
const NOW = new Date('2026-12-09T12:00:00.000Z');

/** Той самий підпис, що його ставить телеграм — щоб тест перевіряв нашу перевірку. */
const sign = (fields: Record<string, string>, token = BOT_TOKEN): string => {
  const checkString = Object.entries(fields)
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');

  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(checkString).digest('hex');

  return new URLSearchParams({ ...fields, hash }).toString();
};

const USER = JSON.stringify({ id: 777000111, first_name: 'Антоніна', username: 'tonia' });

const fresh = (extra: Record<string, string> = {}) =>
  sign({
    user: USER,
    auth_date: String(Math.floor(NOW.getTime() / 1000)),
    query_id: 'AAE',
    ...extra,
  });

describe('verifyInitData', () => {
  it('accepts what Telegram signed and reads the user out of it', () => {
    const result = verifyInitData(fresh(), BOT_TOKEN, NOW);

    expect(result).toEqual({
      ok: true,
      authDate: NOW,
      user: { id: '777000111', firstName: 'Антоніна', lastName: null, username: 'tonia' },
    });
  });

  it('refuses data signed with another bot token', () => {
    // Рівно цей випадок і стереже підпис: чужий бот не має пускати в нашу базу.
    const result = verifyInitData(fresh(), 'другий-бот', NOW);

    expect(result).toEqual({ ok: false, reason: InitDataError.BAD_SIGNATURE });
  });

  it('refuses a tampered id even though the rest is untouched', () => {
    const signed = fresh();
    const swapped = signed.replace('777000111', '777000222');

    expect(verifyInitData(swapped, BOT_TOKEN, NOW)).toEqual({
      ok: false,
      reason: InitDataError.BAD_SIGNATURE,
    });
  });

  it('refuses a rerun of yesterday capture', () => {
    // Перехоплений рядок інакше працював би вічно: телеграм сам термін не ставить.
    const old = String(Math.floor(NOW.getTime() / 1000) - 6 * 60);

    expect(verifyInitData(fresh({ auth_date: old }), BOT_TOKEN, NOW)).toEqual({
      ok: false,
      reason: InitDataError.EXPIRED,
    });
  });

  it('still accepts data a few seconds from the future', () => {
    // Годинник телефона буває попереду нашого; відмовляти через це безглуздо.
    const ahead = String(Math.floor(NOW.getTime() / 1000) + 30);

    expect(verifyInitData(fresh({ auth_date: ahead }), BOT_TOKEN, NOW)).toMatchObject({ ok: true });
  });

  it('leaves the signature field out of the check string', () => {
    // Телеграм додає `signature` для сторонньої перевірки по Ed25519. Наш HMAC
    // її не підписував, тож рядок з нею має лишатися дійсним.
    const signed = `${fresh()}&signature=whatever`;

    expect(verifyInitData(signed, BOT_TOKEN, NOW)).toMatchObject({ ok: true });
  });

  it.each([
    ['порожній рядок', ''],
    ['без підпису', 'user=%7B%7D&auth_date=1'],
  ])('refuses %s', (_name, raw) => {
    expect(verifyInitData(raw, BOT_TOKEN, NOW)).toEqual({
      ok: false,
      reason: InitDataError.MALFORMED,
    });
  });

  it('refuses a signed string that carries no user', () => {
    const signed = sign({ auth_date: String(Math.floor(NOW.getTime() / 1000)), query_id: 'AAE' });

    expect(verifyInitData(signed, BOT_TOKEN, NOW)).toEqual({
      ok: false,
      reason: InitDataError.NO_USER,
    });
  });

  it('keeps a telegram id as text', () => {
    // id уже не вміщається в 32 біти й росте далі. Рядком він іде й у базу, щоб
    // ніде по дорозі не перетворитися на число й не загубити останню цифру.
    const big = sign({
      user: JSON.stringify({ id: 7_820_461_935, first_name: 'Хтось' }),
      auth_date: String(Math.floor(NOW.getTime() / 1000)),
    });

    expect(verifyInitData(big, BOT_TOKEN, NOW)).toMatchObject({
      ok: true,
      user: { id: '7820461935' },
    });
  });

  it('читає плюс у query_id як плюс, а не як пробіл', () => {
    // `query_id` телеграма — base64, і плюс там звичайний символ. Телеграм
    // підписує справжнє значення й кладе плюс у рядок незакодованим.
    //
    // Розбір за правилами HTML-форм перетворив би його на пробіл, і підпис не
    // зійшовся б — у тих користувачів і рівно в тих запусках, де плюс випав.
    // Саме через цю плаваючу природу баг і довелося ловити на проді.
    const fields = {
      user: USER,
      auth_date: String(Math.floor(NOW.getTime() / 1000)),
      query_id: 'AAH+xS9w',
    };

    const checkString = Object.entries(fields)
      .map(([key, value]) => `${key}=${value}`)
      .sort()
      .join('\n');

    const secret = createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const hash = createHmac('sha256', secret).update(checkString).digest('hex');

    const raw = [
      `auth_date=${fields.auth_date}`,
      `query_id=${fields.query_id}`,
      `user=${encodeURIComponent(USER)}`,
      `hash=${hash}`,
    ].join('&');

    expect(verifyInitData(raw, BOT_TOKEN, NOW)).toMatchObject({ ok: true });
  });
});
