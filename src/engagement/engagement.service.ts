import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CourseSection } from '../courses/curriculum/course-section.entity.js';
import { Lesson } from '../courses/curriculum/lesson.entity.js';
import { CoursesService } from '../courses/courses.service.js';
import { EnrollmentsAccessService } from '../enrollments/enrollments-access.service.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import { UserProfile } from '../identity/users/user-profile.entity.js';
import { User } from '../identity/users/user.entity.js';
import { CourseComment } from './course-comment.entity.js';
import { CourseRating } from './course-rating.entity.js';
import type {
  CourseCommentRow,
  LessonCommentRow,
  MyRatingView,
  RatingSummaryView,
} from './dto/engagement-response.dto.js';
import {
  toCourseCommentView,
  toLessonCommentView,
  toMyRatingView,
} from './dto/engagement-response.dto.js';
import { ENGAGEMENT_ERRORS } from './engagement.error-codes.js';
import { LessonComment } from './lesson-comment.entity.js';

/** One page of course comments plus the total count. */
export interface CourseCommentPage {
  items: ReturnType<typeof toCourseCommentView>[];
  total: number;
}

/** One page of lesson comments plus the total count. */
export interface LessonCommentPage {
  items: ReturnType<typeof toLessonCommentView>[];
  total: number;
}

/**
 * Course and lesson engagement: public comments and learner star ratings.
 *
 * Reads reuse `CoursesService.findVisible`, so comments and ratings follow the
 * exact same visibility rules as the course itself (published public courses
 * are anonymous; owners and enrolled learners keep access to private ones).
 * Writes are split by intent: a course comment needs only an authenticated
 * account, while a lesson comment or a rating needs an active enrollment.
 */
@Injectable()
export class EngagementService {
  constructor(
    @InjectRepository(CourseComment)
    private readonly courseComments: Repository<CourseComment>,
    @InjectRepository(LessonComment)
    private readonly lessonComments: Repository<LessonComment>,
    @InjectRepository(CourseRating)
    private readonly ratings: Repository<CourseRating>,
    @InjectRepository(Lesson)
    private readonly lessons: Repository<Lesson>,
    private readonly courses: CoursesService,
    private readonly enrollments: EnrollmentsAccessService,
  ) {}

  /**
   * Lists a course's comments, newest first.
   *
   * @param actor - Optional authenticated caller.
   * @param courseId - Course id.
   * @param offset - Rows to skip.
   * @param limit - Page size.
   */
  async listCourseComments(
    actor: AuthenticatedUser | undefined,
    courseId: string,
    offset: number,
    limit: number,
  ): Promise<CourseCommentPage> {
    await this.courses.findVisible(actor, courseId);

    const [rows, total] = await Promise.all([
      this.courseComments
        .createQueryBuilder('comment')
        .innerJoin(User, 'author', 'author.id = comment.authorId')
        .leftJoin(UserProfile, 'profile', 'profile.userId = author.id')
        .select('comment.id', 'id')
        .addSelect('comment.courseId', 'courseId')
        .addSelect('comment.authorId', 'authorId')
        .addSelect('comment.body', 'body')
        .addSelect('comment.createdAt', 'createdAt')
        .addSelect('comment.updatedAt', 'updatedAt')
        .addSelect('author.username', 'authorUsername')
        .addSelect('profile.firstName', 'authorFirstName')
        .addSelect('profile.lastName', 'authorLastName')
        .addSelect('profile.avatarUrl', 'authorAvatarUrl')
        .where('comment.courseId = :courseId', { courseId })
        .orderBy('comment.createdAt', 'DESC')
        .addOrderBy('comment.id', 'DESC')
        .offset(offset)
        .limit(limit)
        .getRawMany<CourseCommentRow>(),
      this.courseComments.count({ where: { courseId } }),
    ]);

    return { items: rows.map(toCourseCommentView), total };
  }

  /**
   * Adds a comment to a course. Any authenticated caller may comment.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param body - Comment text.
   */
  async createCourseComment(
    actor: AuthenticatedUser,
    courseId: string,
    body: string,
  ): Promise<ReturnType<typeof toCourseCommentView>> {
    await this.courses.findVisible(actor, courseId);
    const saved = await this.courseComments.save(
      this.courseComments.create({ courseId, authorId: actor.id, body }),
    );
    return this.courseCommentView(saved.id);
  }

  /**
   * Deletes a course comment. Allowed for its author, the course owner and
   * superusers.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param commentId - Comment id.
   */
  async deleteCourseComment(
    actor: AuthenticatedUser,
    courseId: string,
    commentId: string,
  ): Promise<void> {
    const comment = await this.courseComments.findOne({
      where: { id: commentId, courseId },
    });
    if (!comment) {
      throw commentNotFound();
    }
    const isOwner = await this.isCourseOwner(actor, courseId);
    if (comment.authorId !== actor.id && !actor.isSuperuser && !isOwner) {
      throw new ForbiddenException({
        code: ENGAGEMENT_ERRORS.commentForbidden,
        message: 'You cannot delete this comment.',
      });
    }
    await this.courseComments.delete({ id: commentId });
  }

  /**
   * Lists a lesson's comments, newest first.
   *
   * @param actor - Optional authenticated caller.
   * @param courseId - Course id.
   * @param lessonId - Lesson id.
   * @param offset - Rows to skip.
   * @param limit - Page size.
   */
  async listLessonComments(
    actor: AuthenticatedUser | undefined,
    courseId: string,
    lessonId: string,
    offset: number,
    limit: number,
  ): Promise<LessonCommentPage> {
    await this.courses.findVisible(actor, courseId);
    await this.assertLessonInCourse(courseId, lessonId);

    const [rows, total] = await Promise.all([
      this.lessonComments
        .createQueryBuilder('comment')
        .innerJoin(User, 'author', 'author.id = comment.authorId')
        .leftJoin(UserProfile, 'profile', 'profile.userId = author.id')
        .select('comment.id', 'id')
        .addSelect('comment.lessonId', 'lessonId')
        .addSelect('comment.authorId', 'authorId')
        .addSelect('comment.body', 'body')
        .addSelect('comment.createdAt', 'createdAt')
        .addSelect('comment.updatedAt', 'updatedAt')
        .addSelect('author.username', 'authorUsername')
        .addSelect('profile.firstName', 'authorFirstName')
        .addSelect('profile.lastName', 'authorLastName')
        .addSelect('profile.avatarUrl', 'authorAvatarUrl')
        .where('comment.lessonId = :lessonId', { lessonId })
        .orderBy('comment.createdAt', 'DESC')
        .addOrderBy('comment.id', 'DESC')
        .offset(offset)
        .limit(limit)
        .getRawMany<LessonCommentRow>(),
      this.lessonComments.count({ where: { lessonId } }),
    ]);

    return { items: rows.map(toLessonCommentView), total };
  }

  /**
   * Adds a comment to a lesson. Requires an active enrollment in the course.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param lessonId - Lesson id.
   * @param body - Comment text.
   */
  async createLessonComment(
    actor: AuthenticatedUser,
    courseId: string,
    lessonId: string,
    body: string,
  ): Promise<ReturnType<typeof toLessonCommentView>> {
    await this.assertLessonInCourse(courseId, lessonId);
    await this.assertEnrolled(actor, courseId);
    const saved = await this.lessonComments.save(
      this.lessonComments.create({ lessonId, authorId: actor.id, body }),
    );
    return this.lessonCommentView(saved.id);
  }

  /**
   * Deletes a lesson comment. Allowed for its author, the course owner and
   * superusers.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param lessonId - Lesson id.
   * @param commentId - Comment id.
   */
  async deleteLessonComment(
    actor: AuthenticatedUser,
    courseId: string,
    lessonId: string,
    commentId: string,
  ): Promise<void> {
    const comment = await this.lessonComments.findOne({
      where: { id: commentId, lessonId },
    });
    if (!comment) {
      throw commentNotFound();
    }
    const isOwner = await this.isCourseOwner(actor, courseId);
    if (comment.authorId !== actor.id && !actor.isSuperuser && !isOwner) {
      throw new ForbiddenException({
        code: ENGAGEMENT_ERRORS.commentForbidden,
        message: 'You cannot delete this comment.',
      });
    }
    await this.lessonComments.delete({ id: commentId });
  }

  /**
   * Reads the aggregate rating of a course plus the caller's own rating.
   *
   * @param actor - Optional authenticated caller.
   * @param courseId - Course id.
   */
  async ratingSummary(
    actor: AuthenticatedUser | undefined,
    courseId: string,
  ): Promise<RatingSummaryView> {
    await this.courses.findVisible(actor, courseId);

    const rows = await this.ratings
      .createQueryBuilder('rating')
      .select('rating.rating', 'rating')
      .addSelect('COUNT(*)', 'count')
      .where('rating.courseId = :courseId', { courseId })
      .groupBy('rating.rating')
      .getRawMany<{ rating: number | string; count: string }>();

    const distribution: Record<string, number> = {
      '1': 0,
      '2': 0,
      '3': 0,
      '4': 0,
      '5': 0,
    };
    let total = 0;
    let sum = 0;
    for (const row of rows) {
      const stars = Number(row.rating);
      const count = Number(row.count);
      distribution[String(stars)] = count;
      total += count;
      sum += stars * count;
    }

    let mine: MyRatingView | null = null;
    if (actor) {
      const own = await this.ratings.findOne({
        where: { courseId, userId: actor.id },
      });
      mine = own ? toMyRatingView(own) : null;
    }

    return {
      courseId,
      averageRating: total === 0 ? null : Math.round((sum / total) * 100) / 100,
      ratingCount: total,
      distribution,
      mine,
    };
  }

  /**
   * Creates or replaces the caller's rating. Requires an active enrollment;
   * the course owner cannot rate their own course.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   * @param rating - Whole stars from 1 to 5.
   */
  async upsertRating(
    actor: AuthenticatedUser,
    courseId: string,
    rating: number,
  ): Promise<RatingSummaryView> {
    const course = await this.courses.findVisible(actor, courseId);
    if (course.viewer?.isOwner) {
      throw new ForbiddenException({
        code: ENGAGEMENT_ERRORS.enrollmentRequired,
        message: 'Only enrolled learners can rate a course.',
      });
    }
    await this.assertEnrolled(actor, courseId);

    const existing = await this.ratings.findOne({
      where: { courseId, userId: actor.id },
    });
    if (existing) {
      existing.rating = rating;
      await this.ratings.save(existing);
    } else {
      await this.ratings.save(
        this.ratings.create({ courseId, userId: actor.id, rating }),
      );
    }

    return this.ratingSummary(actor, courseId);
  }

  /**
   * Removes the caller's rating.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   */
  async deleteRating(
    actor: AuthenticatedUser,
    courseId: string,
  ): Promise<RatingSummaryView> {
    const result = await this.ratings.delete({ courseId, userId: actor.id });
    if (!result.affected) {
      throw new NotFoundException({
        code: ENGAGEMENT_ERRORS.ratingNotFound,
        message: 'You have not rated this course.',
      });
    }
    return this.ratingSummary(actor, courseId);
  }

  /**
   * Reloads one course comment with its author projection.
   *
   * @param id - Comment id.
   */
  private async courseCommentView(
    id: string,
  ): Promise<ReturnType<typeof toCourseCommentView>> {
    const row = await this.courseComments
      .createQueryBuilder('comment')
      .innerJoin(User, 'author', 'author.id = comment.authorId')
      .leftJoin(UserProfile, 'profile', 'profile.userId = author.id')
      .select('comment.id', 'id')
      .addSelect('comment.courseId', 'courseId')
      .addSelect('comment.authorId', 'authorId')
      .addSelect('comment.body', 'body')
      .addSelect('comment.createdAt', 'createdAt')
      .addSelect('comment.updatedAt', 'updatedAt')
      .addSelect('author.username', 'authorUsername')
      .addSelect('profile.firstName', 'authorFirstName')
      .addSelect('profile.lastName', 'authorLastName')
      .addSelect('profile.avatarUrl', 'authorAvatarUrl')
      .where('comment.id = :id', { id })
      .getRawOne<CourseCommentRow>();
    if (!row) {
      throw commentNotFound();
    }
    return toCourseCommentView(row);
  }

  /**
   * Reloads one lesson comment with its author projection.
   *
   * @param id - Comment id.
   */
  private async lessonCommentView(
    id: string,
  ): Promise<ReturnType<typeof toLessonCommentView>> {
    const row = await this.lessonComments
      .createQueryBuilder('comment')
      .innerJoin(User, 'author', 'author.id = comment.authorId')
      .leftJoin(UserProfile, 'profile', 'profile.userId = author.id')
      .select('comment.id', 'id')
      .addSelect('comment.lessonId', 'lessonId')
      .addSelect('comment.authorId', 'authorId')
      .addSelect('comment.body', 'body')
      .addSelect('comment.createdAt', 'createdAt')
      .addSelect('comment.updatedAt', 'updatedAt')
      .addSelect('author.username', 'authorUsername')
      .addSelect('profile.firstName', 'authorFirstName')
      .addSelect('profile.lastName', 'authorLastName')
      .addSelect('profile.avatarUrl', 'authorAvatarUrl')
      .where('comment.id = :id', { id })
      .getRawOne<LessonCommentRow>();
    if (!row) {
      throw commentNotFound();
    }
    return toLessonCommentView(row);
  }

  /**
   * Ensures the lesson belongs to the course.
   *
   * @param courseId - Course id.
   * @param lessonId - Lesson id.
   */
  private async assertLessonInCourse(
    courseId: string,
    lessonId: string,
  ): Promise<void> {
    const found = await this.lessons
      .createQueryBuilder('lesson')
      .innerJoin(CourseSection, 'section', 'section.id = lesson.sectionId')
      .where('lesson.id = :lessonId', { lessonId })
      .andWhere('section.courseId = :courseId', { courseId })
      .getExists();
    if (!found) {
      throw new NotFoundException({
        code: ENGAGEMENT_ERRORS.lessonNotFound,
        message: 'Lesson not found in this course.',
      });
    }
  }

  /**
   * Requires an active enrollment for the caller.
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   */
  private async assertEnrolled(
    actor: AuthenticatedUser,
    courseId: string,
  ): Promise<void> {
    if (!(await this.enrollments.isActiveEnrolled(actor.id, courseId))) {
      throw new ForbiddenException({
        code: ENGAGEMENT_ERRORS.enrollmentRequired,
        message: 'Only enrolled learners can do this.',
      });
    }
  }

  /**
   * Whether the caller owns the course. Visibility failures count as "no".
   *
   * @param actor - Authenticated caller.
   * @param courseId - Course id.
   */
  private async isCourseOwner(
    actor: AuthenticatedUser,
    courseId: string,
  ): Promise<boolean> {
    try {
      const course = await this.courses.findVisible(actor, courseId);
      return course.viewer?.isOwner ?? false;
    } catch {
      return false;
    }
  }
}

/** Builds the canonical comment-not-found exception. */
function commentNotFound(): NotFoundException {
  return new NotFoundException({
    code: ENGAGEMENT_ERRORS.commentNotFound,
    message: 'Comment not found.',
  });
}
