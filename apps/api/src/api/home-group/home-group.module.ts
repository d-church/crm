import { Module } from '@nestjs/common';

import { AttendanceGridService } from './attendance-grid.service';
import { HomeGroupSummaryService } from './home-group-summary.service';
import { HomeGroupController } from './home-group.controller';
import { HomeGroupService } from './home-group.service';

@Module({
  controllers: [HomeGroupController],
  providers: [HomeGroupService, AttendanceGridService, HomeGroupSummaryService],
  exports: [AttendanceGridService, HomeGroupSummaryService],
})
export class HomeGroupModule {}
