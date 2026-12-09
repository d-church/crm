import { Module } from '@nestjs/common';

import { HomeGroupModule } from '@/api/home-group/home-group.module';

import { PersonAttendanceService } from './person-attendance.service';
import { PersonController } from './person.controller';
import { PersonService } from './person.service';
import { PersonAvatarService } from './person-avatar.service';
import { AvatarCleanupService } from './avatar-cleanup.service';
import { AvatarStorage } from './avatar-storage.service';

@Module({
  imports: [HomeGroupModule],
  controllers: [PersonController],
  providers: [
    PersonService,
    PersonAttendanceService,
    PersonAvatarService,
    AvatarCleanupService,
    AvatarStorage,
  ],
  exports: [PersonService],
})
export class PersonModule {}
