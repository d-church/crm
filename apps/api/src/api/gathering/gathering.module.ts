import { Module } from '@nestjs/common';

import { GatheringController } from './gathering.controller';
import { GatheringService } from './gathering.service';
import { GuestService } from './guest.service';

@Module({
  controllers: [GatheringController],
  providers: [GatheringService, GuestService],
})
export class GatheringModule {}
