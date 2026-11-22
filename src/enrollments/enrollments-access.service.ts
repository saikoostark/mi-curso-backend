import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { EnrollmentStatus } from './enrollment.entity.js';
import { Enrollment } from './enrollment.entity.js';

/**
 * Low-level enrollment checks consumed by the course, curriculum and playback
 * read paths.
 *
 * This service is intentionally read-mostly: enrollment creation, activation
 * and revocation are commerce use cases owned by `CommerceService`, which is
 * the only writer of enrollment rows. Keeping the lookup separate lets
 * `CoursesModule` depend on enrollments without importing anything heavier.
 */
@Injectable()
export class EnrollmentsAccessService {
  constructor(
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
  ) {}

  /**
   * Reads the caller's durable enrollment state for one course.
   *
   * @param userId - Learner account id.
   * @param courseId - Course id.
   * @returns `active`, `revoked`, or `null` when never enrolled.
   */
  async statusFor(
    userId: string,
    courseId: string,
  ): Promise<EnrollmentStatus | null> {
    const row = await this.enrollments.findOne({
      where: { userId, courseId },
      select: { status: true },
    });
    return row?.status ?? null;
  }

  /**
   * Whether the caller currently holds course content access.
   *
   * @param userId - Learner account id.
   * @param courseId - Course id.
   */
  async isActiveEnrolled(userId: string, courseId: string): Promise<boolean> {
    return (await this.statusFor(userId, courseId)) === 'active';
  }
}
