import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { EntityManager, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { AuthenticatedUser } from '../../identity/decorators/current-user.decorator.js';
import { MediaAsset } from '../../media/media.entity.js';
import { MEDIA_ERRORS } from '../../media/media.error-codes.js';
import { Course } from '../course.entity.js';
import { COURSE_ERRORS } from '../courses.error-codes.js';
import { CoursesService } from '../courses.service.js';
import { CourseSection } from './course-section.entity.js';
import { CURRICULUM_ERRORS } from './curriculum.error-codes.js';
import { CurriculumReadService } from './curriculum-read.service.js';
import type {
  CurriculumView,
  LessonView,
  SectionView,
} from './curriculum.view.js';
import {
  MANAGER_ACCESS,
  toLessonView,
  toSectionView,
} from './curriculum.view.js';
import { LessonAttachment } from './lesson-attachment.entity.js';
import { Lesson } from './lesson.entity.js';

/** Fields accepted when creating a section. */
export interface CreateSectionInput {
  title: string;
}

/** Mutable section fields; `undefined` leaves a field untouched. */
export interface UpdateSectionInput {
  title?: string;
}

/** Fields accepted when creating a lesson. */
export interface CreateLessonInput {
  title: string;
  description?: string | null;
  videoUrl?: string | null;
  videoAssetId?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  isPreview?: boolean;
}

/** Mutable lesson fields; `undefined` leaves a field untouched. */
export interface UpdateLessonInput {
  title?: string;
  description?: string | null;
  videoUrl?: string | null;
  videoAssetId?: string | null;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  isPreview?: boolean;
}

/**
 * Curriculum write use cases and the visibility-aware read.
 *
 * Writes require the course owner (or a superuser). Every write
 * locks the parent course row so concurrent creates cannot interleave positions.
 * Reads follow the course visibility rules and withhold non-preview lesson
 * content from readers who are not the owner or a superuser.
 */
@Injectable()
export class CurriculumService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly courses: CoursesService,
    private readonly reads: CurriculumReadService,
  ) {}

  /**
   * Reads the curriculum with the same visibility rules as the course itself.
   *
   * The course viewer state decides the lesson access context: managers see
   * every URL, active enrollees may open non-preview lessons (external paid
   * lessons are reported as insecure until a managed asset replaces them),
   * and everyone else only sees preview lessons unlocked.
   *
   * @param actor - Optional authenticated caller.
   * @param courseId - Course id.
   * @returns The curriculum, with per-lesson explicit access states.
   */
  async curriculum(
    actor: AuthenticatedUser | undefined,
    courseId: string,
    viewAs?: 'anonymous' | 'student',
  ): Promise<CurriculumView> {
    const course = await this.courses.findVisible(actor, courseId, viewAs);
    const viewer = course.viewer;
    // A preview deliberately disables manager access so the returned URLs and
    // attachment links match what a real learner would receive.
    const isPreview = viewer?.previewAs != null;
    const isManager =
      !isPreview &&
      actor !== undefined &&
      (actor.id === course.ownerId || (await this.courses.isOversight(actor)));

    return this.reads.curriculum(courseId, {
      isManager,
      canViewContent: viewer?.canAccessContent ?? isManager,
      isPaid: course.priceCents > 0,
    });
  }

  /**
   * Appends a section to the end of the course curriculum.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param input - Section fields.
   * @returns The created section (without lessons).
   */
  async createSection(
    actor: AuthenticatedUser,
    courseId: string,
    input: CreateSectionInput,
  ): Promise<SectionView> {
    await this.courses.assertCanManage(actor, courseId);

    const section = await this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      const repository = manager.getRepository(CourseSection);
      const position = await nextPosition(
        repository.createQueryBuilder('section'),
        'section.courseId = :courseId',
        { courseId },
      );

      return repository.save(
        repository.create({
          courseId,
          title: input.title,
          position,
        }),
      );
    });

    return toSectionView(section, [], MANAGER_ACCESS);
  }

  /**
   * Renames one section of the course.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param input - Fields to change.
   * @returns The updated section with its lessons.
   */
  async updateSection(
    actor: AuthenticatedUser,
    courseId: string,
    sectionId: string,
    input: UpdateSectionInput,
  ): Promise<SectionView> {
    await this.courses.assertCanManage(actor, courseId);

    return this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      const repository = manager.getRepository(CourseSection);
      const section = await repository.findOne({
        where: { id: sectionId, courseId },
      });
      if (!section) {
        throw sectionNotFound();
      }

      if (input.title !== undefined) {
        section.title = input.title;
      }
      await repository.save(section);

      const lessons = await manager.getRepository(Lesson).find({
        where: { sectionId },
        order: { position: 'ASC', id: 'ASC' },
      });
      return toSectionView(section, lessons, MANAGER_ACCESS);
    });
  }

  /**
   * Deletes one section; its lessons cascade.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   */
  async deleteSection(
    actor: AuthenticatedUser,
    courseId: string,
    sectionId: string,
  ): Promise<void> {
    await this.courses.assertCanManage(actor, courseId);

    await this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      const result = await manager
        .getRepository(CourseSection)
        .delete({ id: sectionId, courseId });
      if (!result.affected) {
        throw sectionNotFound();
      }
      await recomputeCourseDuration(manager, courseId);
    });
  }

  /**
   * Appends a lesson to the end of one section.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param input - Lesson fields.
   * @returns The created lesson.
   */
  async createLesson(
    actor: AuthenticatedUser,
    courseId: string,
    sectionId: string,
    input: CreateLessonInput,
  ): Promise<LessonView> {
    await this.courses.assertCanManage(actor, courseId);

    const lesson = await this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      await getSection(manager, courseId, sectionId);

      if (input.videoAssetId != null) {
        await assertVideoAsset(manager, actor, input.videoAssetId);
      }

      const asset =
        input.videoAssetId != null
          ? await assertVideoAsset(manager, actor, input.videoAssetId)
          : null;

      const repository = manager.getRepository(Lesson);
      const position = await nextPosition(
        repository.createQueryBuilder('lesson'),
        'lesson.sectionId = :sectionId',
        { sectionId },
      );

      const saved = await repository.save(
        repository.create({
          sectionId,
          title: input.title,
          description: input.description ?? null,
          videoUrl: input.videoUrl ?? null,
          videoAssetId: input.videoAssetId ?? null,
          thumbnailUrl: input.thumbnailUrl ?? null,
          // A lesson without an explicit duration inherits the video asset's.
          durationSeconds: input.durationSeconds ?? asset?.durationSeconds ?? null,
          isPreview: input.isPreview ?? false,
          position,
        }),
      );
      await recomputeCourseDuration(manager, courseId);
      return saved;
    });

    return toLessonView(lesson, MANAGER_ACCESS);
  }

  /**
   * Changes one lesson of the course.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param lessonId - Lesson id.
   * @param input - Fields to change.
   * @returns The updated lesson.
   */
  async updateLesson(
    actor: AuthenticatedUser,
    courseId: string,
    sectionId: string,
    lessonId: string,
    input: UpdateLessonInput,
  ): Promise<LessonView> {
    await this.courses.assertCanManage(actor, courseId);

    return this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      await getSection(manager, courseId, sectionId);

      const repository = manager.getRepository(Lesson);
      const lesson = await repository.findOne({
        where: { id: lessonId, sectionId },
      });
      if (!lesson) {
        throw lessonNotFound();
      }

      if (input.title !== undefined) {
        lesson.title = input.title;
      }
      if (input.description !== undefined) {
        lesson.description = input.description;
      }
      if (input.videoUrl !== undefined) {
        lesson.videoUrl = input.videoUrl;
      }
      let asset: MediaAsset | null = null;
      if (input.videoAssetId !== undefined) {
        if (input.videoAssetId !== null) {
          asset = await assertVideoAsset(manager, actor, input.videoAssetId);
        }
        lesson.videoAssetId = input.videoAssetId;
      }
      if (input.thumbnailUrl !== undefined) {
        lesson.thumbnailUrl = input.thumbnailUrl;
      }
      if (input.durationSeconds !== undefined) {
        lesson.durationSeconds = input.durationSeconds;
      } else if (lesson.durationSeconds === null && asset?.durationSeconds != null) {
        lesson.durationSeconds = asset.durationSeconds;
      }
      if (input.isPreview !== undefined) {
        lesson.isPreview = input.isPreview;
      }

      await repository.save(lesson);
      await recomputeCourseDuration(manager, courseId);
      return toLessonView(lesson, MANAGER_ACCESS);
    });
  }

  /**
   * Deletes one lesson.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param lessonId - Lesson id.
   */
  async deleteLesson(
    actor: AuthenticatedUser,
    courseId: string,
    sectionId: string,
    lessonId: string,
  ): Promise<void> {
    await this.courses.assertCanManage(actor, courseId);

    await this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      await getSection(manager, courseId, sectionId);

      const result = await manager
        .getRepository(Lesson)
        .delete({ id: lessonId, sectionId });
      if (!result.affected) {
        throw lessonNotFound();
      }
      await recomputeCourseDuration(manager, courseId);
    });
  }

  /**
   * Attaches an uploaded image or file to one lesson.
   *
   * The asset must belong to the caller (or the caller must be a superuser)
   * and be an image/file: videos become the lesson's managed video instead.
   * Re-attaching the same asset is idempotent.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param lessonId - Lesson id.
   * @param mediaAssetId - Asset to attach.
   * @returns The refreshed curriculum.
   */
  async attachMedia(
    actor: AuthenticatedUser,
    courseId: string,
    sectionId: string,
    lessonId: string,
    mediaAssetId: string,
  ): Promise<CurriculumView> {
    await this.courses.assertCanManage(actor, courseId);

    await this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      await getSection(manager, courseId, sectionId);

      const lesson = await manager
        .getRepository(Lesson)
        .findOne({ where: { id: lessonId, sectionId } });
      if (!lesson) {
        throw lessonNotFound();
      }

      const asset = await manager
        .getRepository(MediaAsset)
        .findOne({ where: { id: mediaAssetId } });
      if (!asset) {
        throw mediaNotFound();
      }
      if (actor.id !== asset.ownerId && !actor.isSuperuser) {
        throw mediaForbidden();
      }
      if (asset.kind === 'video') {
        throw invalidAttachmentKind();
      }

      const repository = manager.getRepository(LessonAttachment);
      const existing = await repository.findOne({
        where: { lessonId, mediaAssetId },
      });
      if (!existing) {
        await repository.save(repository.create({ lessonId, mediaAssetId }));
      }
    });

    return this.reads.curriculum(courseId, MANAGER_ACCESS);
  }

  /**
   * Detaches one image/file from a lesson. The asset stays in the library.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param lessonId - Lesson id.
   * @param attachmentId - Attachment row id.
   * @returns The refreshed curriculum.
   */
  async detachMedia(
    actor: AuthenticatedUser,
    courseId: string,
    sectionId: string,
    lessonId: string,
    attachmentId: string,
  ): Promise<CurriculumView> {
    await this.courses.assertCanManage(actor, courseId);

    await this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      await getSection(manager, courseId, sectionId);

      const lesson = await manager
        .getRepository(Lesson)
        .findOne({ where: { id: lessonId, sectionId } });
      if (!lesson) {
        throw lessonNotFound();
      }

      const result = await manager
        .getRepository(LessonAttachment)
        .delete({ id: attachmentId, lessonId });
      if (!result.affected) {
        throw attachmentNotFound();
      }
    });

    return this.reads.curriculum(courseId, MANAGER_ACCESS);
  }

  /**
   * Rewrites section positions from an explicit ordered id list.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param sectionIds - Every section id of the course, in the new order.
   * @returns The reordered curriculum.
   */
  async reorderSections(
    actor: AuthenticatedUser,
    courseId: string,
    sectionIds: string[],
  ): Promise<CurriculumView> {
    await this.courses.assertCanManage(actor, courseId);

    await this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      const repository = manager.getRepository(CourseSection);
      const current = await repository.find({
        where: { courseId },
        select: { id: true },
      });
      assertCompleteOrder(
        current.map((section) => section.id),
        sectionIds,
      );

      for (const [index, id] of sectionIds.entries()) {
        await repository.update({ id, courseId }, { position: index + 1 });
      }
    });

    return this.reads.curriculum(courseId, MANAGER_ACCESS);
  }

  /**
   * Rewrites lesson positions of one section from an explicit ordered list.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param sectionId - Section id.
   * @param lessonIds - Every lesson id of the section, in the new order.
   * @returns The reordered curriculum.
   */
  async reorderLessons(
    actor: AuthenticatedUser,
    courseId: string,
    sectionId: string,
    lessonIds: string[],
  ): Promise<CurriculumView> {
    await this.courses.assertCanManage(actor, courseId);

    await this.dataSource.transaction(async (manager) => {
      await lockCourse(manager, courseId);
      await getSection(manager, courseId, sectionId);

      const repository = manager.getRepository(Lesson);
      const current = await repository.find({
        where: { sectionId },
        select: { id: true },
      });
      assertCompleteOrder(
        current.map((lesson) => lesson.id),
        lessonIds,
      );

      for (const [index, id] of lessonIds.entries()) {
        await repository.update({ id, sectionId }, { position: index + 1 });
      }
    });

    return this.reads.curriculum(courseId, MANAGER_ACCESS);
  }
}

/**
 * Locks the parent course row for the duration of a curriculum write.
 *
 * The lock serializes position allocation and reorders; soft-deleted courses
 * are invisible to `findOne` and therefore rejected.
 *
 * @param manager - Transaction manager.
 * @param courseId - Course id.
 */
async function lockCourse(
  manager: EntityManager,
  courseId: string,
): Promise<void> {
  const course = await manager.getRepository(Course).findOne({
    where: { id: courseId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!course) {
    throw new NotFoundException({
      code: COURSE_ERRORS.courseNotFound,
      message: 'Course not found.',
    });
  }
}

/**
 * Loads a section that belongs to the course.
 *
 * @param manager - Transaction manager.
 * @param courseId - Course id.
 * @param sectionId - Section id.
 * @returns The section row.
 * @throws NotFoundException when the section is not part of the course.
 */
async function getSection(
  manager: EntityManager,
  courseId: string,
  sectionId: string,
): Promise<CourseSection> {
  const section = await manager
    .getRepository(CourseSection)
    .findOne({ where: { id: sectionId, courseId } });
  if (!section) {
    throw sectionNotFound();
  }
  return section;
}

/**
 * Computes the next 1-based position in a course or section scope.
 *
 * @param query - Query builder already selected to the scoped entity.
 * @param predicate - Scope predicate (for example `lesson.sectionId = :sectionId`).
 * @param parameters - Predicate parameters.
 * @returns The next position.
 */
async function nextPosition<Entity extends ObjectLiteral>(
  query: SelectQueryBuilder<Entity>,
  predicate: string,
  parameters: Record<string, string>,
): Promise<number> {
  const row = await query
    .select('COALESCE(MAX(position), 0)', 'max')
    .where(predicate, parameters)
    .getRawOne<{ max: string | number }>();

  return Number(row?.max ?? 0) + 1;
}

/**
 * Ensures a reorder payload names every current row exactly once.
 *
 * Ordering is a full replacement: omitting a row would silently strand it.
 *
 * @param current - Ids currently stored in the scope.
 * @param requested - Ids supplied by the caller.
 * @throws BadRequestException when the sets differ.
 */
function assertCompleteOrder(current: string[], requested: string[]): void {
  if (
    current.length !== requested.length ||
    new Set(requested).size !== requested.length
  ) {
    throw orderMismatch();
  }

  const currentIds = new Set(current);
  if (!requested.every((id) => currentIds.has(id))) {
    throw orderMismatch();
  }
}

/** Builds the canonical section-not-found exception. */
function sectionNotFound(): NotFoundException {
  return new NotFoundException({
    code: CURRICULUM_ERRORS.sectionNotFound,
    message: 'Section not found.',
  });
}

/** Builds the canonical lesson-not-found exception. */
function lessonNotFound(): NotFoundException {
  return new NotFoundException({
    code: CURRICULUM_ERRORS.lessonNotFound,
    message: 'Lesson not found.',
  });
}

/**
 * Ensures a media asset may be used as a lesson's managed video.
 *
 * @param manager - Transaction manager.
 * @param actor - Caller owning the course.
 * @param id - Media asset id.
 * @throws NotFoundException when the asset does not exist.
 * @throws ForbiddenException when the caller does not own the asset.
 * @throws BadRequestException when the asset is not a video.
 */
async function assertVideoAsset(
  manager: EntityManager,
  actor: AuthenticatedUser,
  id: string,
): Promise<MediaAsset> {
  const asset = await manager.getRepository(MediaAsset).findOne({
    where: { id },
  });
  if (!asset) {
    throw mediaNotFound();
  }
  if (actor.id !== asset.ownerId && !actor.isSuperuser) {
    throw mediaForbidden();
  }
  if (asset.kind !== 'video') {
    throw new BadRequestException({
      code: 'invalid_media_kind',
      message: 'Only video assets can be set as a lesson video.',
    });
  }
  return asset;
}

/**
 * Recomputes the persisted course duration from its lessons.
 *
 * Runs inside the same transaction as the curriculum write, so the column can
 * never drift from the lesson rows served to clients.
 *
 * @param manager - Transaction manager.
 * @param courseId - Course id.
 */
async function recomputeCourseDuration(
  manager: EntityManager,
  courseId: string,
): Promise<void> {
  await manager.query(
    'UPDATE "courses" course SET "durationSeconds" = COALESCE((' +
      'SELECT SUM(lesson."durationSeconds") FROM "lessons" lesson' +
      ' INNER JOIN "course_sections" section ON section."id" = lesson."sectionId"' +
      ' WHERE section."courseId" = $1), 0) WHERE course."id" = $1',
    [courseId],
  );
}

/** Builds the canonical media-not-found exception. */
function mediaNotFound(): NotFoundException {
  return new NotFoundException({
    code: MEDIA_ERRORS.mediaNotFound,
    message: 'Media asset not found.',
  });
}

/** Builds the media-ownership exception. */
function mediaForbidden(): ForbiddenException {
  return new ForbiddenException({
    code: MEDIA_ERRORS.mediaForbidden,
    message: 'Only the asset owner can use this media.',
  });
}

/** Builds the attachment-kind exception. */
function invalidAttachmentKind(): BadRequestException {
  return new BadRequestException({
    code: 'invalid_attachment_kind',
    message:
      'Only images and files can be attached; choose a video as the lesson video.',
  });
}

/** Builds the attachment-not-found exception. */
function attachmentNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'lesson_attachment_not_found',
    message: 'Attachment not found.',
  });
}

/** Builds the reorder-payload mismatch exception. */
function orderMismatch(): BadRequestException {
  return new BadRequestException({
    code: CURRICULUM_ERRORS.orderMismatch,
    message:
      'The ordered ids must match every item currently in the scope exactly.',
  });
}
