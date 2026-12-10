import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';

import { TelegramBotService } from './telegram-bot.service';
import { getMiniAppUrl, isTelegramConfigured } from './telegram.config';

/**
 * Налаштування бота під час старту.
 *
 * Кнопку меню й список команд телеграм памʼятає на своєму боці, тож зазвичай це
 * роблять руками один раз у BotFather. Ми робимо це з коду навмисно: інакше
 * після переїзду на інший домен мініап тихо відкриватиметься за старою адресою,
 * і ніхто не здогадається, чому в лідерів «не працює».
 *
 * Помилки ковтає сам клієнт Bot API — застосунок через неналаштований бот
 * падати не повинен.
 */
@Injectable()
export class TelegramSetupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TelegramSetupService.name);

  constructor(private readonly telegramBotService: TelegramBotService) {}

  public async onApplicationBootstrap(): Promise<void> {
    if (!isTelegramConfigured()) return;

    const url = getMiniAppUrl();

    // Телеграм приймає web_app лише з HTTPS. Локальна розробка йде по http —
    // там кнопку не ставимо, щоб не ламати бойове налаштування тестовим запуском.
    if (!url.startsWith('https://')) {
      this.logger.log(`Mini app URL is not HTTPS (${url}) — menu button left as is.`);

      return;
    }

    await this.telegramBotService.setMenuButton(url);
    await this.telegramBotService.setCommands();

    this.logger.log(`Bot menu button points at ${url}`);
  }
}
