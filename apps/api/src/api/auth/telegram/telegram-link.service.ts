import { randomBytes } from 'node:crypto';

import { Injectable, NotFoundException } from '@nestjs/common';

import { RedisService } from '@/infra/redis/redis.service';
import { PrismaService } from '@/infra/prisma/prisma.service';

/**
 * Прив'язка телеграма до акаунта — одноразовим кодом з CRM.
 *
 * Спокуса зробити простіше — питати в мініапі email і пароль один раз. Так не
 * можна: у лідерів, заведених пачкою, пароль стандартний, і ми б просто
 * протягнули цю діру в новий канал. Тому рішення «це справді він» ухвалює той,
 * хто вже має доступ до CRM, а лідер лише тисне посилання.
 *
 * Код живе в Redis, а не в базі: він одноразовий і на добу, і рядок у таблиці
 * після себе лишати йому ні до чого.
 */
const TTL_SECONDS = 24 * 60 * 60;
const KEY = (code: string) => `telegram:link:${code}`;

@Injectable()
export class TelegramLinkService {
  constructor(
    private readonly redisService: RedisService,
    private readonly prismaService: PrismaService,
  ) {}

  /** Видати код і зібрати посилання, яке лідеру лишається тільки відкрити. */
  public async issue(userId: string, botUsername: string): Promise<{ code: string; url: string }> {
    const user = await this.prismaService.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) throw new NotFoundException('User not found');

    // 128 біт випадковості: код живе добу й ніде не показується списком, але
    // підібрати його означало б отримати чужий акаунт.
    const code = randomBytes(16).toString('base64url');

    await this.redisService.save(KEY(code), userId, TTL_SECONDS);

    return { code, url: `https://t.me/${botUsername}?start=link_${code}` };
  }

  /**
   * Погасити код і прив'язати телеграм. Повертає імʼя користувача, щоб бот
   * відповів «готово, Антоніно», а не безлико.
   *
   * Код гасимо до запису: якщо прив'язка впаде, краще змусити видати новий, ніж
   * лишити робочий код у чаті, звідки його можна переслати.
   */
  public async consume(
    code: string,
    telegram: { id: string; username: string | null },
  ): Promise<{ firstName: string } | null> {
    const key = KEY(code);
    const userId = await this.redisService.get(key);

    if (userId === null) return null;

    await this.redisService.del(key);

    // Той самий телеграм міг уже бути прив'язаний до іншого акаунта. Знімаємо
    // стару прив'язку: інакше унікальний індекс просто кине помилку, і людина
    // побачить «щось пішло не так» без жодного пояснення.
    await this.prismaService.user.updateMany({
      where: { telegramId: telegram.id, id: { not: userId } },
      data: { telegramId: null, telegramUsername: null, telegramLinkedAt: null },
    });

    const linked = await this.prismaService.user.update({
      where: { id: userId },
      data: {
        telegramId: telegram.id,
        telegramUsername: telegram.username,
        telegramLinkedAt: new Date(),
      },
      select: { firstName: true },
    });

    return linked;
  }

  /** Чи знає бот цей телеграм. Потрібне, щоб відповісти кнопкою, а не інструкцією. */
  public async findLinked(telegramId: string): Promise<{ firstName: string } | null> {
    return this.prismaService.user.findUnique({
      where: { telegramId },
      select: { firstName: true },
    });
  }

  /** Відвʼязати — кнопка в CRM. Телефон загубився, акаунт лишається. */
  public async unlink(userId: string): Promise<void> {
    await this.prismaService.user.update({
      where: { id: userId },
      data: { telegramId: null, telegramUsername: null, telegramLinkedAt: null },
    });
  }
}
