import { Module } from '@nestjs/common';

import { StatisticsController } from './statistics.controller';
import { HomeGroupWeekService } from './home-group-week.service';
import { StatisticsService } from './statistics.service';

@Module({
  controllers: [StatisticsController],
  providers: [StatisticsService, HomeGroupWeekService],
})
export class StatisticsModule {}
