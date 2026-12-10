import { ServiceUnavailableException } from '@nestjs/common';

import { getBotUsername, isTelegramConfigured } from './telegram.config';

/**
 * Поведінка за відсутньої конфігурації.
 *
 * Перевіряємо саме тип помилки: з нього випливає, що побачить адміністратор.
 * Звичайний `Error` тут уже був — і давав «Internal server error» на кнопці
 * «створити посилання», через що причину довелося шукати в коді.
 */
describe('telegram config', () => {
  const saved = process.env.TELEGRAM_BOT_USERNAME;

  afterEach(() => {
    if (saved === undefined) delete process.env.TELEGRAM_BOT_USERNAME;
    else process.env.TELEGRAM_BOT_USERNAME = saved;
  });

  it('пояснює, якої змінної бракує, і не вдає внутрішню помилку', () => {
    delete process.env.TELEGRAM_BOT_USERNAME;

    expect(() => getBotUsername()).toThrow(ServiceUnavailableException);
    expect(() => getBotUsername()).toThrow('TELEGRAM_BOT_USERNAME');
  });

  it('вважає порожній рядок за незадану змінну', () => {
    process.env.TELEGRAM_BOT_USERNAME = '   ';

    expect(() => getBotUsername()).toThrow(ServiceUnavailableException);
    expect(isTelegramConfigured()).toBe(false);
  });

  it('прибирає @, щоб посилання t.me не подвоювало його', () => {
    process.env.TELEGRAM_BOT_USERNAME = '@dchurch_bot';

    expect(getBotUsername()).toBe('dchurch_bot');
  });
});
