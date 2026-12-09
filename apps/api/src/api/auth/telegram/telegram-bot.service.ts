import { Injectable, Logger } from '@nestjs/common';

import { getBotToken } from './telegram.config';

/**
 * Тонкий клієнт Bot API: рівно те, що нам треба, без бібліотеки.
 *
 * Бот тут нічого не веде й нічого не памʼятає — він лише відповідає на `/start`
 * і згодом слатиме нагадування. Заради двох методів тягнути фреймворк із
 * власним циклом подій і станом не варто, тим більше що працюємо вебхуком: наш
 * сервер уже слухає HTTPS на цьому ж домені.
 */
@Injectable()
export class TelegramBotService {
  private readonly logger = new Logger(TelegramBotService.name);

  public async sendMessage(
    chatId: string,
    text: string,
    options: { webAppUrl?: string; buttonText?: string } = {},
  ): Promise<void> {
    const replyMarkup =
      options.webAppUrl === undefined
        ? undefined
        : {
            inline_keyboard: [
              [{ text: options.buttonText ?? 'Відкрити', web_app: { url: options.webAppUrl } }],
            ],
          };

    await this.call('sendMessage', {
      chat_id: chatId,
      text,
      ...(replyMarkup === undefined ? {} : { reply_markup: replyMarkup }),
    });
  }

  /**
   * Помилку надсилання ковтаємо свідомо.
   *
   * Користувач міг заблокувати бота або видалити чат — це нормальний стан, а не
   * збій нашого запиту. Прив'язка на той момент уже відбулася, і валити через це
   * обробку вебхука означало б змусити телеграм повторювати апдейт по колу.
   */
  private async call(method: string, body: unknown): Promise<void> {
    try {
      const response = await fetch(`https://api.telegram.org/bot${getBotToken()}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        this.logger.warn(`Telegram ${method} failed: ${response.status} ${await response.text()}`);
      }
    } catch (error) {
      this.logger.warn(`Telegram ${method} failed`, error);
    }
  }
}
