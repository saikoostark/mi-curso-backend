import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Course } from '../courses/course.entity.js';
import { Enrollment } from './enrollment.entity.js';
import type { EnrollmentView, EnrolledCourseView } from './enrollment.view.js';

/** Raw enrollment row plus its selected columns. */
interface EnrollmentRow {
  id: string;
  courseId: string;
  status: Enrollment['status'];
  enrolledAt: Date | string;
  revokedAt: Date | string | null;
}

/**
 * Read side for learner enrollments (My Learning).
 *
 * Enrollment pages are loaded from their own indexed scan, then the page's
 * course rows are batch-fetched with soft-deleted records included: history
 * must resolve even after a course is deleted, and `contentAvailable` tells the
 * learner whether opening the course can still serve content.
 */
@Injectable()
export class EnrollmentsReadService {
  constructor(
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectRepository(Course)
    private readonly courses: Repository<Course>,
  ) {}

  /**
   * Lists the learner's active enrollments, newest first.
   *
   * @param userId - Learner account id.
   * @param options - Offset pagination.
   * @returns The page rows and total matching count.
   */
  async listMine(
    userId: string,
    options: { offset: number; limit: number },
  ): Promise<{ items: EnrollmentView[]; total: number }> {
    const base = () =>
      this.enrollments
        .createQueryBuilder('enrollment')
        .where('enrollment.userId = :userId AND enrollment.status = :status', {
          userId,
          status: 'active' as const,
        });

    const [rows, total] = await Promise.all([
      base()
        .select('enrollment.id', 'id')
        .addSelect('enrollment.courseId', 'courseId')
        .addSelect('enrollment.status', 'status')
        .addSelect('enrollment.enrolledAt', 'enrolledAt')
        .addSelect('enrollment.revokedAt', 'revokedAt')
        .orderBy('enrollment.enrolledAt', 'DESC')
        .addOrderBy('enrollment.id', 'DESC')
        .offset(options.offset)
        .limit(options.limit)
        .getRawMany<EnrollmentRow>(),
      base().getCount(),
    ]);

    const courses = await this.courseSummaries(rows.map((row) => row.courseId));

    const items = rows.map((row) => ({
      id: row.id,
      status: row.status,
      enrolledAt: toIso(row.enrolledAt) as string,
      revokedAt: toIso(row.revokedAt),
      course: courses.get(row.courseId) as EnrolledCourseView,
    }));

    return { items, total };
  }

  /**
   * Batch-loads course summaries, including soft-deleted rows.
   *
   * @param courseIds - Course ids on the page.
   * @returns Map from course id to its summary view.
   */
  private async courseSummaries(
    courseIds: string[],
  ): Promise<Map<string, EnrolledCourseView>> {
    const result = new Map<string, EnrolledCourseView>();
    if (courseIds.length === 0) {
      return result;
    }

    const courses = await this.courses
      .createQueryBuilder('course')
      .withDeleted()
      .where('course.id IN (:...courseIds)', { courseIds })
      .getMany();

    for (const course of courses) {
      result.set(course.id, {
        id: course.id,
        title: course.title,
        slug: course.slug,
        ownerId: course.ownerId,
        status: course.status,
        visibility: course.visibility,
        contentAvailable: course.deletedAt === null,
      });
    }

    return result;
  }
}

/** Converts a date column value to its ISO representation. */
function toIso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}
