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
import { ApiStandardErrors } from '../../common/http/api-standard-errors.decorator.js';
import type { MessageDataDto } from '../../common/http/message-response.dto.js';
import { MessageResponseDto } from '../../common/http/message-response.dto.js';
import { CurrentUser } from '../../identity/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../identity/decorators/current-user.decorator.js';
import { OptionalCurrentUser } from '../../identity/decorators/optional-current-user.decorator.js';
import { JwtAuthGuard } from '../../identity/guards/jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from '../../identity/guards/optional-jwt-auth.guard.js';
import { CurriculumService } from './curriculum.service.js';
import {
  AttachMediaDto,
  CreateLessonDto,
  CreateSectionDto,
  ReorderLessonsDto,
  ReorderSectionsDto,
  UpdateLessonDto,
  UpdateSectionDto,
} from './dto/curriculum.dto.js';
import { CourseReadQueryDto } from '../dto/course.dto.js';
import {
  CurriculumResponseDto,
  LessonResponseDto,
  SectionResponseDto,
} from './dto/curriculum-response.dto.js';

/**
 * Course curriculum management (`/courses/:courseId`).
 *
 * Anonymous readers see the curriculum of a published public course, with
 * non-preview lesson URLs withheld. Owners and superusers see everything and
 * are the only callers allowed to write sections, lessons and their order.
 */
@ApiTags('Course curriculum')
@ApiStandardErrors()
@Controller('courses/:courseId')
export class CurriculumController {
  constructor(private readonly curriculum: CurriculumService) {}

  /**
   * Reads the curriculum with the course's visibility rules.
   *
   * @param actor - Optional authenticated caller.
   * @param courseId - Course id.
   */
  @Get('curriculum')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiOperation({
    summary: 'Read a course curriculum',
    description:
      'Published public courses are anonymous; owners and superusers may preview any state and see every lesson URL.',
  })
  @ApiOkResponse({ type: CurriculumResponseDto })
  async detail(
    @OptionalCurrentUser() actor: AuthenticatedUser | undefined,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query() query: CourseReadQueryDto,
  ) {
    return this.curriculum.curriculum(actor, courseId, query.viewAs);
  }

  /**
   * Appends a section.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param dto - Section fields.
   */
  @Post('sections')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Create a section' })
  @ApiCreatedResponse({ type: SectionResponseDto })
  async createSection(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: CreateSectionDto,
  ) {
    return this.curriculum.createSection(actor, courseId, dto);
  }

  /**
   * Replaces the section order.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param dto - Every section id in the new order.
   */
  @Put('sections/order')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Reorder course sections' })
  @ApiOkResponse({ type: CurriculumResponseDto })
  async reorderSections(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: ReorderSectionsDto,
  ) {
    return this.curriculum.reorderSections(actor, courseId, dto.sectionIds);
  }

  /**
   * Renames a section.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param dto - Fields to change.
   */
  @Patch('sections/:sectionId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Update a section' })
  @ApiOkResponse({ type: SectionResponseDto })
  async updateSection(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Body() dto: UpdateSectionDto,
  ) {
    return this.curriculum.updateSection(actor, courseId, sectionId, dto);
  }

  /**
   * Deletes a section and its lessons.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   */
  @Delete('sections/:sectionId')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Delete a section' })
  @ApiOkResponse({ type: MessageResponseDto })
  async deleteSection(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
  ): Promise<MessageDataDto> {
    await this.curriculum.deleteSection(actor, courseId, sectionId);
    return { message: 'Section deleted.' };
  }

  /**
   * Appends a lesson.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param dto - Lesson fields.
   */
  @Post('sections/:sectionId/lessons')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Create a lesson' })
  @ApiCreatedResponse({ type: LessonResponseDto })
  async createLesson(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Body() dto: CreateLessonDto,
  ) {
    return this.curriculum.createLesson(actor, courseId, sectionId, dto);
  }

  /**
   * Replaces the lesson order inside one section.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param dto - Every lesson id of the section in the new order.
   */
  @Put('sections/:sectionId/lessons/order')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Reorder lessons in a section' })
  @ApiOkResponse({ type: CurriculumResponseDto })
  async reorderLessons(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Body() dto: ReorderLessonsDto,
  ) {
    return this.curriculum.reorderLessons(
      actor,
      courseId,
      sectionId,
      dto.lessonIds,
    );
  }

  /**
   * Changes a lesson.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param lessonId - Lesson id.
   * @param dto - Fields to change.
   */
  @Patch('sections/:sectionId/lessons/:lessonId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Update a lesson' })
  @ApiOkResponse({ type: LessonResponseDto })
  async updateLesson(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() dto: UpdateLessonDto,
  ) {
    return this.curriculum.updateLesson(
      actor,
      courseId,
      sectionId,
      lessonId,
      dto,
    );
  }

  /**
   * Attaches an uploaded image or file to a lesson.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param lessonId - Lesson id.
   * @param dto - Asset to attach.
   */
  @Post('sections/:sectionId/lessons/:lessonId/attachments')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Attach an image or file to a lesson' })
  @ApiCreatedResponse({ type: CurriculumResponseDto })
  async attachMedia(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() dto: AttachMediaDto,
  ) {
    return this.curriculum.attachMedia(
      actor,
      courseId,
      sectionId,
      lessonId,
      dto.mediaAssetId,
    );
  }

  /**
   * Detaches one image or file from a lesson.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param lessonId - Lesson id.
   * @param attachmentId - Attachment row id.
   */
  @Delete('sections/:sectionId/lessons/:lessonId/attachments/:attachmentId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Detach an image or file from a lesson' })
  @ApiOkResponse({ type: CurriculumResponseDto })
  async detachMedia(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.curriculum.detachMedia(
      actor,
      courseId,
      sectionId,
      lessonId,
      attachmentId,
    );
  }

  /**
   * Deletes a lesson.
   *
   * @param actor - Authenticated user.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param lessonId - Lesson id.
   */
  @Delete('sections/:sectionId/lessons/:lessonId')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Delete a lesson' })
  @ApiOkResponse({ type: MessageResponseDto })
  async deleteLesson(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ): Promise<MessageDataDto> {
    await this.curriculum.deleteLesson(actor, courseId, sectionId, lessonId);
    return { message: 'Lesson deleted.' };
  }
}
