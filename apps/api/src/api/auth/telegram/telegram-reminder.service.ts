import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { PrismaService } from '@/infra/prisma/prisma.service';
import { RedisService } from '@/infra/redis/redis.service';

import { TelegramBotService } from './telegram-bot.service';
import { getMiniAppUrl, isTelegramConfigured } from './telegram.config';

/**
 * Нагадування лідеру відмітити зустріч, яка вже пройшла.
 *
 * Це й є та частина, заради якої бот узагалі потрібен. Мініап вирішує «незручно
 * відмічати з телефона», але не вирішує «забув, що треба». Лідер не відкриває
 * CRM за звичкою — а от у телеграм заходить щодня.
 *
 * Шлемо один раз на зустріч і тільки в денний час. Нагадування, яке приходить
 * щодня, перестають читати вже на третій день, а те, що прилетіло о шостій
 * ранку, дратує й не допомагає.
 */
const REMINDED_KEY = (gatheringId: string) => `telegram:reminded:${gatheringId}`;

/** Поки зустріч свіжа, лідера не чіпаємо: він відмітить сам. */
const GRACE_HOURS = 14;

/** Глибше не нагадуємо: за два тижні це вже не нагадування, а докір. */
const GIVE_UP_DAYS = 14;

/** Щоб нагадування не повторилося, коли Redis втратить ключ на тижні. */
const REMINDED_TTL_SECONDS = 30 * 24 * 60 * 60;

@Injectable()
export class TelegramReminderService {
  private readonly logger = new Logger(TelegramReminderService.name);

  constructor(
    private readonly prismaService: PrismaService,
    private readonly redisService: RedisService,
    private readonly telegramBotService: TelegramBotService,
  ) {}

  /**
   * Двічі на день: вдень і ввечері.
   *
   * Більшість груп збирається ввечері, тож вечірній запуск застає сьогоднішні
   * зустрічі ще теплими, а денний — ті, що пройшли вчора пізно.
   */
  @Cron('0 13,20 * * *', { timeZone: 'Europe/Kyiv' })
  public async remind(): Promise<void> {
    if (!isTelegramConfigured()) return;

    const pending = await this.pendingGatherings();

    for (const gathering of pending) {
      const chatId = gathering.homeGroup?.leader?.user?.telegramId ?? null;

      if (chatId === null || chatId === '') continue;
      if (!(await this.claim(gathering.id))) continue;

      await this.telegramBotService.sendMessage(
        chatId,
        `Зустріч «${gathering.homeGroup?.name ?? 'групи'}» ${when(gathering.startsAt)} ще не відмічена.`,
        {
          webAppUrl: getMiniAppUrl(),
          buttonText: 'Відмітити',
        },
      );
    }

    if (pending.length > 0) this.logger.log(`Checked ${pending.length} unmarked gathering(s)`);
  }

  /**
   * Зустрічі домашніх груп, що пройшли й лишилися без жодної відмітки.
   *
   * Саме «без жодної», а не «відмічені частково»: часткових у нас не буває —
   * сервер не дає зберегти неповний список.
   */
  private async pendingGatherings() {
    const now = new Date();
    const until = new Date(now.getTime() - GRACE_HOURS * 60 * 60 * 1000);
    const since = new Date(now.getTime() - GIVE_UP_DAYS * 24 * 60 * 60 * 1000);

    return this.prismaService.gathering.findMany({
      where: {
        homeGroupId: { not: null },
        startsAt: { gte: since, lte: until },
        attendances: { none: {} },
      },
      select: {
        id: true,
        startsAt: true,
        homeGroup: {
          select: {
            name: true,
            leader: { select: { user: { select: { telegramId: true } } } },
          },
        },
      },
      orderBy: { startsAt: 'asc' },
    });
  }

  /**
   * Забираємо право нагадати — рівно один раз на зустріч.
   *
   * Ключ ставимо до надсилання, а не після: краще загубити одне нагадування
   * через збій мережі, ніж надіслати його двічі. Друге нагадування про те саме
   * читається як несправність, і далі лідер ігнорує вже всі.
   */
  private async claim(gatheringId: string): Promise<boolean> {
    const key = REMINDED_KEY(gatheringId);

    if ((await this.redisService.get(key)) !== null) return false;

    await this.redisService.save(key, '1', REMINDED_TTL_SECONDS);

    return true;
  }
}

const when = (startsAt: Date): string =>
  startsAt.toLocaleDateString('uk-UA', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Kyiv',
  });
