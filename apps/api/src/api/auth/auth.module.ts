import { Module, forwardRef } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';

import { UserModule } from '@/api/user/user.module';

import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { PasswordResetService } from './password-reset.service';

import { JwtStrategy } from './strategies/jwt.strategy';
import { TelegramAuthService } from './telegram/telegram-auth.service';
import { TelegramBotService } from './telegram/telegram-bot.service';
import { TelegramLinkService } from './telegram/telegram-link.service';
import { TelegramReminderService } from './telegram/telegram-reminder.service';
import { TelegramSetupService } from './telegram/telegram-setup.service';
import { TelegramController } from './telegram/telegram.controller';

@Module({
  imports: [
    forwardRef(() => UserModule),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_SECRET'),
        signOptions: { algorithm: 'HS256' },
        ignoreExpiration: false,
      }),
    }),
  ],
  controllers: [AuthController, TelegramController],
  providers: [
    AuthService,
    JwtStrategy,
    PasswordResetService,
    TelegramAuthService,
    TelegramLinkService,
    TelegramBotService,
    TelegramReminderService,
    TelegramSetupService,
  ],
})
export class AuthModule {}
