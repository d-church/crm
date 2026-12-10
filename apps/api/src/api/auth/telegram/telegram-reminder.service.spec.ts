import type { PrismaService } from '@/infra/prisma/prisma.service';
import type { RedisService } from '@/infra/redis/redis.service';

import type { TelegramBotService } from './telegram-bot.service';
import { TelegramReminderService } from './telegram-reminder.service';

describe('TelegramReminderService', () => {
  const findMany = jest.fn();
  const get = jest.fn();
  const save = jest.fn();
  const sendMessage = jest.fn();

  const service = new TelegramReminderService(
    { gathering: { findMany } } as unknown as PrismaService,
    { get, save } as unknown as RedisService,
    { sendMessage } as unknown as TelegramBotService,
  );

  const gathering = (id: string, telegramId: string | null) => ({
    id,
    startsAt: new Date('2026-12-05T19:00:00.000Z'),
    homeGroup: {
      name: 'Домашня група Тоні',
      leader: { user: telegramId === null ? null : { telegramId } },
    },
  });

  beforeEach(() => {
    jest.resetAllMocks();
    process.env.TELEGRAM_BOT_TOKEN = '1:token';
    process.env.TELEGRAM_BOT_USERNAME = 'bot';
    process.env.TELEGRAM_WEBHOOK_SECRET = 'secret';
    process.env.APP_PUBLIC_URL = 'https://crm.example.com';
  });

  it('reminds the leader about an unmarked gathering', async () => {
    findMany.mockResolvedValue([gathering('x1', '777')]);
    get.mockResolvedValue(null);

    await service.remind();

    const [chatId, text, options] = sendMessage.mock.calls[0] as [string, string, object];

    expect(chatId).toBe('777');
    expect(text).toContain('Домашня група Тоні');
    expect(options).toMatchObject({ webAppUrl: 'https://crm.example.com/tg' });
  });

  it('never reminds twice about the same gathering', async () => {
    // Друге нагадування про те саме читається як несправність, і далі лідер
    // ігнорує вже всі.
    findMany.mockResolvedValue([gathering('x1', '777')]);
    get.mockResolvedValue('1');

    await service.remind();

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('marks the gathering as reminded before sending', async () => {
    // Краще загубити одне нагадування через збій мережі, ніж надіслати двічі.
    findMany.mockResolvedValue([gathering('x1', '777')]);
    get.mockResolvedValue(null);
    sendMessage.mockRejectedValue(new Error('network'));

    await expect(service.remind()).rejects.toThrow();
    expect(save).toHaveBeenCalledWith('telegram:reminded:x1', '1', expect.any(Number));
  });

  it('skips a leader without telegram', async () => {
    findMany.mockResolvedValue([gathering('x1', null)]);
    get.mockResolvedValue(null);

    await service.remind();

    expect(sendMessage).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('does nothing when the bot is not configured', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;

    await service.remind();

    expect(findMany).not.toHaveBeenCalled();
  });

  it('asks only for gatherings with no marks at all', async () => {
    findMany.mockResolvedValue([]);

    await service.remind();

    const [{ where }] = findMany.mock.calls[0] as [{ where: Record<string, unknown> }];

    expect(where).toMatchObject({ attendances: { none: {} }, homeGroupId: { not: null } });
  });
});
