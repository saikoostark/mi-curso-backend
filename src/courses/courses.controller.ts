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
import { paginated } from '../common/http/api-response.js';
import { ApiStandardErrors } from '../common/http/api-standard-errors.decorator.js';
import type { MessageDataDto } from '../common/http/message-response.dto.js';
import { MessageResponseDto } from '../common/http/message-response.dto.js';
import { buildPaginationMeta } from '../common/http/pagination.js';
import { CurrentUser } from '../identity/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import { OptionalCurrentUser } from '../identity/decorators/optional-current-user.decorator.js';
import { JwtAuthGuard } from '../identity/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../identity/guards/optional-jwt-auth.guard.js';
import {
  CourseListResponseDto,
  CourseResponseDto,
} from './dto/course-response.dto.js';
import {
  CourseReadQueryDto,
  CreateCourseDto,
  ListCoursesQueryDto,
  ListPublicCoursesQueryDto,
  UpdateCourseDto,
} from './dto/course.dto.js';
import { CoursesService } from './courses.service.js';

/**
 * Self-service course management (`/courses`).
 *
 * Public users may read a published, public course by id. Creating or changing
 * a course requires an authenticated caller and enforces ownership;
 * drafts, private courses and archives remain visible to their owner.
 */
@ApiTags('Courses')
@ApiStandardErrors()
@Controller('courses')
export class CoursesController {
  constructor(private readonly courses: CoursesService) {}

  /**
   * Lists the caller's own courses, including all lifecycle states.
   *
   * @param actor - Authenticated caller.
   * @param query - Filters and paging.
   */
  @Get('mine')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List my courses' })
  @ApiOkResponse({ type: CourseListResponseDto })
  async mine(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListCoursesQueryDto,
  ) {
    const { items, total } = await this.courses.listOwn(actor, {
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
      status: query.status,
      visibility: query.visibility,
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
   * Lists published public courses for anonymous discovery.
   *
   * @param query - Filters, sort and paging.
   */
  @Get()
  @ApiOperation({
    summary: 'List published public courses',
    description:
      'Discovery feed of published public courses; a catalogId filter includes descendant nodes.',
  })
  @ApiOkResponse({ type: CourseListResponseDto })
  async list(@Query() query: ListPublicCoursesQueryDto) {
    const { items, total } = await this.courses.listPublic({
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
      catalogId: query.catalogId,
      catalogIds: query.catalogIds,
      search: query.search,
      minPriceCents: query.minPriceCents,
      maxPriceCents: query.maxPriceCents,
      minDurationSeconds: query.minDurationSeconds,
      maxDurationSeconds: query.maxDurationSeconds,
      minRating: query.minRating,
      sort: query.sort,
      order: query.order,
    });

    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * Reads a course with public visibility rules.
   *
   * @param actor - Optional authenticated caller.
   * @param id - Course id.
   */
  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary: 'Read a course',
    description:
      'Published public courses are anonymous; owners and superusers may preview any state.',
  })
  @ApiOkResponse({ type: CourseResponseDto })
  async detail(
    @OptionalCurrentUser() actor: AuthenticatedUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CourseReadQueryDto,
  ) {
    return this.courses.findVisible(actor, id, query.viewAs);
  }

  /**
   * Creates a draft owned by the caller.
   *
   * @param actor - Authenticated user.
   * @param dto - Course fields.
   */
  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Create a course draft' })
  @ApiCreatedResponse({ type: CourseResponseDto })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateCourseDto,
  ) {
    return this.courses.createForOwner(actor, dto);
  }

  /**
   * Updates a course owned by the caller.
   *
   * @param actor - Authenticated user.
   * @param id - Course id.
   * @param dto - Fields to change.
   */
  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Update my course' })
  @ApiOkResponse({ type: CourseResponseDto })
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCourseDto,
  ) {
    return this.courses.updateOwn(actor, id, dto);
  }

  /**
   * Soft-deletes a course owned by the caller.
   *
   * @param actor - Authenticated user.
   * @param id - Course id.
   */
  @Delete(':id')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Delete my course' })
  @ApiOkResponse({ type: MessageResponseDto })
  async remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MessageDataDto> {
    await this.courses.removeOwn(actor, id);
    return { message: 'Course deleted.' };
  }
}
