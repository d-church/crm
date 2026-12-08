import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Length } from 'class-validator';

import { PersonGender } from '@/infra/prisma/prisma.service';

/**
 * Новенький на домашній групі. Полів мінімум: лідер заповнює це посеред
 * зустрічі, а не за столом. Решту картки доповнять потім ті, кому видно більше.
 */
export class CreateNewcomerDto {
  @ApiProperty({ example: 'Даня' })
  @IsString()
  @Length(1, 60)
  firstName: string;

  @ApiPropertyOptional({ example: 'Гаджа' })
  @IsOptional()
  @IsString()
  @Length(1, 60)
  lastName?: string;

  @ApiProperty({ enum: PersonGender })
  @IsEnum(PersonGender)
  gender: PersonGender;

  @ApiPropertyOptional({ example: '+380931234567' })
  @IsOptional()
  @IsString()
  @Length(3, 32)
  phone?: string;
}
