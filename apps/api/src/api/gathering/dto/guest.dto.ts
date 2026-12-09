import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsOptional, IsString, IsUUID } from 'class-validator';

export class GuestSearchDto {
  /** Шукаємо від двох літер — інакше поле пошуку віддавало б цілу спільноту. */
  @ApiPropertyOptional({ example: 'Чеч' })
  @IsOptional()
  @IsString()
  q?: string;
}

export class AddGuestsDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true })
  personIds: string[];
}
