import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { Authorization } from '@/common/decorators';
import { Role } from '@/infra/prisma/prisma.service';

import { TelegramAuthService } from './telegram-auth.service';
import { TelegramBotService } from './telegram-bot.service';
import { TelegramLinkService } from './telegram-link.service';
import { TelegramLoginDto, TelegramUpdateDto } from './dto/telegram.dto';
import { getBotUsername, getMiniAppUrl, getWebhookSecret } from './telegram.config';

/** Де живе мініап: той самий домен, окремий префікс. */
@ApiTags('Telegram')
@Controller('telegram')
export class TelegramController {
  constructor(
    private readonly telegramAuthService: TelegramAuthService,
    private readonly telegramLinkService: TelegramLinkService,
    private readonly telegramBotService: TelegramBotService,
  ) {}

  @ApiOperation({ summary: 'Вхід у мініап за підписом телеграма' })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  public login(@Body() { initData }: TelegramLoginDto) {
    return this.telegramAuthService.login(initData);
  }

  @Authorization(Role.SUPERADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Посилання, яким користувач привʼяже свій телеграм' })
  @Post('link/:userId')
  public link(@Param('userId') userId: string) {
    return this.telegramLinkService.issue(userId, getBotUsername());
  }

  @Authorization(Role.SUPERADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Відвʼязати телеграм від акаунта' })
  @Delete('link/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  public unlink(@Param('userId') userId: string): Promise<void> {
    return this.telegramLinkService.unlink(userId);
  }

  /**
   * Вебхук бота.
   *
   * Адреса сама по собі нічого не захищає — її видно в налаштуваннях вебхука й
   * у логах проксі. Пускає всередину лише спільний секрет, який телеграм шле
   * заголовком; без збігу це просто чужий запит.
   *
   * Відповідаємо 200 завжди, коли секрет збігся: телеграм повторює апдейт на
   * будь-яку іншу відповідь, а повторювати тут нічого — код уже погашено.
   */
  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  public async webhook(
    @Headers('x-telegram-bot-api-secret-token') secret: string | undefined,
    @Body() update: TelegramUpdateDto,
  ): Promise<{ ok: true }> {
    if (secret !== getWebhookSecret()) throw new ForbiddenException();

    await this.handleStart(update);

    return { ok: true };
  }

  /**
   * Будь-яке повідомлення боту, не лише `/start`.
   *
   * Лідер пише боту «привіт» чи тисне меню — і має отримати кнопку, а не
   * мовчанку. Бот тут нічого не веде: він або привʼязує, або показує вхід.
   */
  private async handleStart(update: TelegramUpdateDto): Promise<void> {
    const message = update.message;
    const from = message?.from;
    const text = (message?.text ?? '').trim();

    if (from === undefined || text === '') return;

    const payload = text.startsWith('/start') ? text.slice('/start'.length).trim() : '';
    const chatId = String(message?.chat?.id ?? from.id);

    if (!payload.startsWith('link_')) {
      await this.greet(chatId, String(from.id));

      return;
    }

    const linked = await this.telegramLinkService.consume(payload.slice('link_'.length), {
      id: String(from.id),
      username: from.username ?? null,
    });

    if (linked === null) {
      await this.telegramBotService.sendMessage(
        chatId,
        'Посилання вже використане або застаріле. Попросіть адміністратора надіслати нове.',
      );

      return;
    }

    await this.telegramBotService.sendMessage(
      chatId,
      `Готово, ${linked.firstName}. Тепер відвідуваність можна відмічати звідси.`,
      { webAppUrl: getMiniAppUrl(), buttonText: 'Відкрити' },
    );
  }

  /**
   * Відповідь тому, хто просто написав боту.
   *
   * Якщо телеграм уже привʼязаний — одразу кнопка. Саме цей шлях лідер
   * проходить щотижня, і відсилати його по нове посилання щоразу означало б
   * зробити бота непотрібним.
   */
  private async greet(chatId: string, telegramId: string): Promise<void> {
    const linked = await this.telegramLinkService.findLinked(telegramId);

    if (linked === null) {
      await this.telegramBotService.sendMessage(
        chatId,
        'Це бот для лідерів домашніх груп. Щоб увійти, відкрийте посилання, яке надішле адміністратор.',
      );

      return;
    }

    await this.telegramBotService.sendMessage(
      chatId,
      `Вітаю, ${linked.firstName}. Відмічати зустрічі можна тут.`,
      { webAppUrl: getMiniAppUrl(), buttonText: 'Відкрити' },
    );
  }
}
