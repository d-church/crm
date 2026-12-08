import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import type { Viewer } from '@/api/access/visibility';
import type { Actor } from '@/api/activity/activity.service';
import { Authorization, CurrentActor, CurrentViewer } from '@/common/decorators';
import { Role } from '@/infra/prisma/prisma.service';

import { AddGuestsDto, GuestSearchDto } from './dto/guest.dto';
import { CreateNewcomerDto } from './dto/newcomer.dto';
import { GuestService } from './guest.service';
import {
  CreateGatheringDto,
  FindGatheringsDto,
  MarkAttendanceDto,
  UpdateGatheringDto,
} from './dto/gathering.dto';
import { GatheringService } from './gathering.service';

@ApiTags('Gatherings')
@Controller('gatherings')
export class GatheringController {
  constructor(
    private readonly gatheringService: GatheringService,
    private readonly guestService: GuestService,
  ) {}

  @Authorization()
  @ApiOperation({ summary: 'Календар зібрань за проміжком дат' })
  @Get()
  public findAll(@Query() query: FindGatheringsDto, @CurrentViewer() viewer: Viewer) {
    return this.gatheringService.findAll(query, viewer);
  }

  @Authorization()
  @ApiOperation({ summary: 'Одне зібрання' })
  @Get(':id')
  public findOne(@Param('id') id: string, @CurrentViewer() viewer: Viewer) {
    return this.gatheringService.findOne(id, viewer);
  }

  /** Лідер створює зібрання у своїй області; загальноцерковне — лише адмін. */
  @Authorization(Role.SUPERADMIN, Role.ADMIN, Role.LEADER)
  @ApiOperation({ summary: 'Створити зібрання або серію наперед' })
  @Post()
  public create(@Body() dto: CreateGatheringDto, @CurrentViewer() viewer: Viewer) {
    return this.gatheringService.create(dto, viewer);
  }

  @Authorization(Role.SUPERADMIN, Role.ADMIN, Role.LEADER)
  @ApiOperation({ summary: 'Змінити зібрання' })
  @Patch(':id')
  public update(
    @Param('id') id: string,
    @Body() dto: UpdateGatheringDto,
    @CurrentViewer() viewer: Viewer,
  ) {
    return this.gatheringService.update(id, dto, viewer);
  }

  @Authorization(Role.SUPERADMIN, Role.ADMIN, Role.LEADER)
  @ApiOperation({ summary: 'Прибрати зібрання разом з відмітками' })
  @Delete(':id')
  public remove(@Param('id') id: string, @CurrentViewer() viewer: Viewer) {
    return this.gatheringService.remove(id, viewer);
  }

  @Authorization()
  @ApiOperation({ summary: 'Кого користувач може відмітити на цьому зібранні' })
  @Get(':id/roster')
  public roster(@Param('id') id: string, @CurrentViewer() viewer: Viewer) {
    return this.gatheringService.roster(id, viewer);
  }

  @Authorization()
  @ApiOperation({ summary: 'Хто був і кого не було — серед видимих користувачу людей' })
  @Get(':id/attendance')
  public attendance(@Param('id') id: string, @CurrentViewer() viewer: Viewer) {
    return this.gatheringService.attendance(id, viewer);
  }

  @Authorization()
  @ApiOperation({ summary: 'Проставити відмітки пачкою' })
  @Post(':id/attendance')
  public mark(
    @Param('id') id: string,
    @Body() dto: MarkAttendanceDto,
    @CurrentViewer() viewer: Viewer,
    @CurrentActor() actor: Actor,
  ) {
    return this.gatheringService.mark(id, dto, viewer, actor);
  }

  @Authorization()
  @ApiOperation({ summary: 'Хто дописаний гостем на цій зустрічі' })
  @Get(':id/guests')
  public guests(@Param('id') id: string, @CurrentViewer() viewer: Viewer) {
    return this.guestService.list(id, viewer);
  }

  @Authorization()
  @ApiOperation({ summary: 'Кого можна дописати гостем — у межах спільнот групи' })
  @Get(':id/guests/search')
  public guestPool(
    @Param('id') id: string,
    @Query() { q }: GuestSearchDto,
    @CurrentViewer() viewer: Viewer,
  ) {
    return this.guestService.pool(id, q ?? '', viewer);
  }

  @Authorization()
  @ApiOperation({ summary: 'Дописати гостей на зустріч' })
  @Post(':id/guests')
  public addGuests(
    @Param('id') id: string,
    @Body() { personIds }: AddGuestsDto,
    @CurrentViewer() viewer: Viewer,
    @CurrentActor() actor: Actor,
  ) {
    return this.guestService.add(id, personIds, viewer, actor);
  }

  /**
   * Лідер заводить людину, якої в базі ще немає. Площа його доступу від цього
   * не росте: бачити новенького він буде через опіку, а не через область.
   */
  @Authorization(Role.SUPERADMIN, Role.ADMIN, Role.LEADER, Role.CONNECT)
  @ApiOperation({ summary: 'Завести новеньку людину просто зі зустрічі й відмітити її' })
  @Post(':id/guests/new')
  public createNewcomer(
    @Param('id') id: string,
    @Body() dto: CreateNewcomerDto,
    @CurrentViewer() viewer: Viewer,
    @CurrentActor() actor: Actor,
  ) {
    return this.guestService.createNewcomer(id, dto, viewer, actor);
  }

  @Authorization()
  @ApiOperation({ summary: 'Прибрати гостя зі зустрічі' })
  @Delete(':id/guests/:personId')
  public removeGuest(
    @Param('id') id: string,
    @Param('personId') personId: string,
    @CurrentViewer() viewer: Viewer,
  ) {
    return this.guestService.remove(id, personId, viewer);
  }
}
