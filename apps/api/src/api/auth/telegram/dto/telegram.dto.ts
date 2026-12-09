import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsObject, IsOptional, IsString, Length } from 'class-validator';

export class TelegramLoginDto {
  /**
   * Сирий рядок від телеграма — саме рядок, а не розібрані поля: підпис
   * рахується з того, що прийшло, байт у байт, і будь-яке переупорядкування
   * по дорозі його ламає.
   */
  @ApiProperty({ example: 'user=%7B...%7D&auth_date=1796768000&hash=...' })
  @IsString()
  @Length(1, 4096)
  initData: string;
}

/**
 * Апдейт від бота — рівно ті поля, які читає `/start`.
 *
 * Описувати весь Update немає сенсу: решту ми не торкаємо, а зайві поля
 * валідатор і так відкине. Тіло приходить ззовні, тож нічого тут не вважається
 * надійним, поки не збігся секрет вебхука.
 */
export class TelegramUpdateDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  message?: {
    text?: string;
    chat?: { id: number | string };
    from?: { id: number | string; username?: string; first_name?: string };
  };

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  update_id?: number;
}
