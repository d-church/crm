import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import type { Viewer } from '@/api/access/visibility';
import { Authorization, CurrentViewer } from '@/common/decorators';
import { Role } from '@/infra/prisma/prisma.service';

import { AttendanceGridService } from './attendance-grid.service';
import { CreateHomeGroupDto } from './dto/create-home-group.dto';
import { FindHomeGroupsDto } from './dto/find-home-groups.dto';
import { GridDepthDto } from './dto/grid-depth.dto';
import { UpdateHomeGroupDto } from './dto/update-home-group.dto';
import { HomeGroupSummaryService } from './home-group-summary.service';
import { HomeGroupService } from './home-group.service';

@ApiTags('Home groups')
@Controller('home-groups')
export class HomeGroupController {
  constructor(
    private readonly homeGroupService: HomeGroupService,
    private readonly attendanceGridService: AttendanceGridService,
    private readonly homeGroupSummaryService: HomeGroupSummaryService,
  ) {}

  /**
   * Стоїть вище за `:id`, інакше «summary» прилетить туди як ідентифікатор.
   */
  @Authorization()
  @ApiOperation({ summary: 'Зведення по групах: де не відмічено й скільки приходить' })
  @Get('summary')
  public summary(@CurrentViewer() viewer: Viewer) {
    return this.homeGroupSummaryService.of(viewer);
  }

  @Authorization()
  @ApiOperation({ summary: 'Відвідуваність групи сіткою: люди × останні зустрічі' })
  @Get(':id/attendance')
  public attendance(
    @Param('id') id: string,
    @Query() { depth }: GridDepthDto,
    @CurrentViewer() viewer: Viewer,
  ) {
    return this.attendanceGridService.of(id, viewer, depth);
  }

  @Authorization()
  @ApiOperation({ summary: 'List home groups with their people counts and leaders' })
  @Get()
  public findAll(@Query() query: FindHomeGroupsDto) {
    return this.homeGroupService.findAll(query);
  }

  @Authorization()
  @ApiOperation({ summary: 'Get home group details' })
  @Get(':id')
  public findOne(@Param('id') id: string) {
    return this.homeGroupService.findOne(id);
  }

  @Authorization(Role.SUPERADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Create a home group' })
  @Post()
  public create(@Body() dto: CreateHomeGroupDto) {
    return this.homeGroupService.create(dto);
  }

  @Authorization(Role.SUPERADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Update a home group' })
  @Patch(':id')
  public update(@Param('id') id: string, @Body() dto: UpdateHomeGroupDto) {
    return this.homeGroupService.update(id, dto);
  }

  @Authorization(Role.SUPERADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Delete a home group and clear its memberships' })
  @Delete(':id')
  public remove(@Param('id') id: string) {
    return this.homeGroupService.remove(id);
  }
}
