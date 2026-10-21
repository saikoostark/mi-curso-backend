import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { paginated } from '../../common/http/api-response.js';
import { ApiStandardErrors } from '../../common/http/api-standard-errors.decorator.js';
import type { MessageDataDto } from '../../common/http/message-response.dto.js';
import { MessageResponseDto } from '../../common/http/message-response.dto.js';
import { buildPaginationMeta } from '../../common/http/pagination.js';
import { JwtAuthGuard } from '../../identity/guards/jwt-auth.guard.js';
import {
  CourseListResponseDto,
  CourseResponseDto,
} from '../../courses/dto/course-response.dto.js';
import {
  AdminCreateCourseDto,
  AdminListCoursesQueryDto,
  UpdateCourseDto,
} from '../../courses/dto/course.dto.js';
import {
  CanCreateCourses,
  CanDeleteCourses,
  CanReadCourses,
  CanUpdateCourses,
} from './courses.guards.js';
import { AdminCoursesService } from './admin-courses.service.js';

/**
 * Administrative course management (`/admin/courses`).
 *
 * The public/owner routes live at `/courses`; these routes can read any state,
 * update any course and soft-delete it, each behind its concrete capability.
 */
@ApiTags('Admin courses')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@UseGuards(JwtAuthGuard)
@Controller('admin/courses')
export class AdminCoursesController {
  constructor(private readonly courses: AdminCoursesService) {}

  /**
   * Lists every active course with administrative filters.
   *
   * @param query - Filters, owner/catalog scope and paging.
   */
  @Get()
  @UseGuards(CanReadCourses)
  @ApiOperation({ summary: 'List courses for management' })
  @ApiOkResponse({ type: CourseListResponseDto })
  async list(@Query() query: AdminListCoursesQueryDto) {
    const { items, total } = await this.courses.list({
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
      status: query.status,
      visibility: query.visibility,
      ownerId: query.ownerId,
      catalogId: query.catalogId,
      search: query.search,
      sort: query.sort,
      order: query.order,
    });

    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * Reads any active course.
   *
   * @param id - Course id.
   */
  @Get(':id')
  @UseGuards(CanReadCourses)
  @ApiOperation({ summary: 'Read any course' })
  @ApiOkResponse({ type: CourseResponseDto })
  async detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.courses.detail(id);
  }

  /**
   * Creates a draft for a selected content creator.
   *
   * @param dto - Course fields and owner.
   */
  @Post()
  @UseGuards(CanCreateCourses)
  @ApiOperation({ summary: 'Create a course for a content creator' })
  @ApiCreatedResponse({ type: CourseResponseDto })
  async create(@Body() dto: AdminCreateCourseDto) {
    return this.courses.create(dto);
  }

  /**
   * Updates any course.
   *
   * @param id - Course id.
   * @param dto - Fields to change.
   */
  @Patch(':id')
  @UseGuards(CanUpdateCourses)
  @ApiOperation({ summary: 'Update any course' })
  @ApiOkResponse({ type: CourseResponseDto })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCourseDto,
  ) {
    return this.courses.update(id, dto);
  }

  /**
   * Soft-deletes any course.
   *
   * @param id - Course id.
   */
  @Delete(':id')
  @HttpCode(200)
  @UseGuards(CanDeleteCourses)
  @ApiOperation({ summary: 'Delete any course' })
  @ApiOkResponse({ type: MessageResponseDto })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MessageDataDto> {
    await this.courses.remove(id);
    return { message: 'Course deleted.' };
  }
}
