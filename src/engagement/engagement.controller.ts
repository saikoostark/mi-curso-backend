import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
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
import {
  buildPaginationMeta,
  PaginationQueryDto,
} from '../common/http/pagination.js';
import { CurrentUser } from '../identity/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import { OptionalCurrentUser } from '../identity/decorators/optional-current-user.decorator.js';
import { JwtAuthGuard } from '../identity/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../identity/guards/optional-jwt-auth.guard.js';
import { CreateCommentDto, UpsertRatingDto } from './dto/engagement.dto.js';
import {
  CourseCommentView,
  LessonCommentView,
  RatingSummaryView,
} from './dto/engagement-response.dto.js';
import { EngagementService } from './engagement.service.js';

/**
 * Course and lesson engagement (`/courses/:courseId`).
 *
 * Comments and rating summaries are public for any course the caller can read
 * (anonymous visitors included). Writing a course comment needs an
 * authenticated account; writing a lesson comment or a rating needs an active
 * enrollment. Deletes are limited to the author, the course owner and
 * superusers.
 */
@ApiTags('Course engagement')
@ApiStandardErrors()
@Controller('courses/:courseId')
export class EngagementController {
  constructor(private readonly engagement: EngagementService) {}

  /**
   * Lists a course's comments.
   *
   * @param actor - Optional authenticated caller.
   * @param courseId - Course id.
   * @param query - Paging.
   */
  @Get('comments')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'List course comments' })
  @ApiOkResponse({ description: 'Paged list of course comments.' })
  async listCourseComments(
    @OptionalCurrentUser() actor: AuthenticatedUser | undefined,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query() query: PaginationQueryDto,
  ) {
    const { items, total } = await this.engagement.listCourseComments(
      actor,
      courseId,
      (query.page - 1) * query.limit,
      query.limit,
    );
    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * Adds a comment to a course.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param dto - Comment body.
   */
  @Post('comments')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Comment on a course' })
  @ApiCreatedResponse({ type: CourseCommentView })
  async createCourseComment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.engagement.createCourseComment(actor, courseId, dto.body);
  }

  /**
   * Deletes a course comment.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param commentId - Comment id.
   */
  @Delete('comments/:commentId')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Delete a course comment' })
  @ApiOkResponse({ type: MessageResponseDto })
  async deleteCourseComment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
  ): Promise<MessageDataDto> {
    await this.engagement.deleteCourseComment(actor, courseId, commentId);
    return { message: 'Comment deleted.' };
  }

  /**
   * Reads the course rating summary and the caller's own rating.
   *
   * @param actor - Optional authenticated caller.
   * @param courseId - Course id.
   */
  @Get('ratings')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Read a course rating summary' })
  @ApiOkResponse({ type: RatingSummaryView })
  async ratingSummary(
    @OptionalCurrentUser() actor: AuthenticatedUser | undefined,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.engagement.ratingSummary(actor, courseId);
  }

  /**
   * Creates or replaces the caller's rating.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param dto - Star value.
   */
  @Put('ratings')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Rate a course (enrolled learners)' })
  @ApiOkResponse({ type: RatingSummaryView })
  async upsertRating(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: UpsertRatingDto,
  ) {
    return this.engagement.upsertRating(actor, courseId, dto.rating);
  }

  /**
   * Removes the caller's rating.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   */
  @Delete('ratings')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Remove my course rating' })
  @ApiOkResponse({ type: RatingSummaryView })
  async deleteRating(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.engagement.deleteRating(actor, courseId);
  }

  /**
   * Lists a lesson's comments.
   *
   * @param actor - Optional authenticated caller.
   * @param courseId - Course id.
   * @param lessonId - Lesson id.
   * @param query - Paging.
   */
  @Get('lessons/:lessonId/comments')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'List lesson comments' })
  @ApiOkResponse({ description: 'Paged list of lesson comments.' })
  async listLessonComments(
    @OptionalCurrentUser() actor: AuthenticatedUser | undefined,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Query() query: PaginationQueryDto,
  ) {
    const { items, total } = await this.engagement.listLessonComments(
      actor,
      courseId,
      lessonId,
      (query.page - 1) * query.limit,
      query.limit,
    );
    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * Adds a comment to a lesson (enrolled learners only).
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param lessonId - Lesson id.
   * @param dto - Comment body.
   */
  @Post('lessons/:lessonId/comments')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Comment on a lesson (enrolled learners)' })
  @ApiCreatedResponse({ type: LessonCommentView })
  async createLessonComment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.engagement.createLessonComment(
      actor,
      courseId,
      lessonId,
      dto.body,
    );
  }

  /**
   * Deletes a lesson comment.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param lessonId - Lesson id.
   * @param commentId - Comment id.
   */
  @Delete('lessons/:lessonId/comments/:commentId')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Delete a lesson comment' })
  @ApiOkResponse({ type: MessageResponseDto })
  async deleteLessonComment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
  ): Promise<MessageDataDto> {
    await this.engagement.deleteLessonComment(
      actor,
      courseId,
      lessonId,
      commentId,
    );
    return { message: 'Comment deleted.' };
  }
}
