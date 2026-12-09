import { Module } from '@nestjs/common';

import { AttendanceGridService } from './attendance-grid.service';
import { HomeGroupController } from './home-group.controller';
import { HomeGroupService } from './home-group.service';

@Module({
  controllers: [HomeGroupController],
  providers: [HomeGroupService, AttendanceGridService],
  exports: [AttendanceGridService],
})
export class HomeGroupModule {}
