import { ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';

import { toSafeUser } from '@/api/user/user.service';
import { PrismaService } from '@/infra/prisma/prisma.service';

import { AuthService } from '../auth.service';

import { InitDataError, verifyInitData } from './init-data';
import { getBotToken } from './telegram.config';

/**
 * Вхід у мініап.
 *
 * Пароля тут немає: телеграм уже підписав, хто це, і нам лишається перевірити
 * підпис і віддати ту саму пару токенів, що й звичайний вхід. Далі весь API
 * працює без жодних знижок на «це ж мініап» — той самий `Viewer`, ті самі
 * області, той самий `sessionVersion`, яким сесію можна відкликати.
 *
 * Невідомий телеграм — це відмова, а не реєстрація. Інакше будь-хто, хто
 * відкрив бота, заводив би собі акаунт у церковній базі.
 */
@Injectable()
export class TelegramAuthService {
  private readonly logger = new Logger(TelegramAuthService.name);

  constructor(
    private readonly prismaService: PrismaService,
    private readonly authService: AuthService,
  ) {}

  public async login(initData: string) {
    const result = verifyInitData(initData, getBotToken());

    if (!result.ok) {
      // Причину назовні не віддаємо: вона підказувала б, що саме підправити.
      this.logger.warn(`Telegram init data rejected: ${result.reason}`);

      throw new UnauthorizedException(
        result.reason === InitDataError.EXPIRED
          ? 'Сесія застаріла — відкрийте застосунок ще раз'
          : 'Не вдалося підтвердити телеграм',
      );
    }

    const user = await this.prismaService.user.findUnique({
      where: { telegramId: result.user.id },
    });

    if (!user) {
      throw new ForbiddenException(
        'Цей телеграм ще не привʼязаний до акаунта. Попросіть адміністратора надіслати посилання для входу',
      );
    }

    // Юзернейм міняють, і для звʼязку з людиною важливий саме свіжий. Пишемо
    // лише коли змінився, щоб не смикати базу на кожне відкриття застосунку.
    if (user.telegramUsername !== result.user.username) {
      await this.prismaService.user.update({
        where: { id: user.id },
        data: { telegramUsername: result.user.username },
      });
    }

    const { sessionVersion, ...rest } = user;
    const tokens = await this.authService.issueTokens(user.id, sessionVersion);

    return { user: toSafeUser(rest), ...tokens };
  }
}
