import { Module } from '@nestjs/common';

import { HomeGroupModule } from '@/api/home-group/home-group.module';

import { OverviewController } from './overview.controller';
import { OverviewService } from './overview.service';

@Module({
  imports: [HomeGroupModule],
  controllers: [OverviewController],
  providers: [OverviewService],
})
export class OverviewModule {}
