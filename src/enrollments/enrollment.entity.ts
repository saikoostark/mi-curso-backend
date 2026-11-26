import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Course } from '../courses/course.entity.js';
import { User } from '../identity/users/user.entity.js';

/** Enrollment lifecycle. Only `active` grants access. */
export const ENROLLMENT_STATUSES = ['active', 'revoked'] as const;

/** Enrollment status value. */
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

/**
 * One learner's durable relationship with one course.
 *
 * A `(userId, courseId)` pair exists at most once: a refund flips the row to
 * `revoked` (preserving history) and a later purchase reactivates the same row,
 * so `enrolledAt` always records the first acquisition. Access checks only ever
 * honour `active`; the row survives course archiving, private visibility and
 * soft deletion because both FKs are RESTRICT.
 */
@Entity('enrollments')
@Index('uq_enrollments_user_course', ['userId', 'courseId'], { unique: true })
@Index('idx_enrollments_user_status_enrolled_at', [
  'userId',
  'status',
  'enrolledAt',
  'id',
])
@Index('idx_enrollments_course_status', ['courseId', 'status'])
@Check('CHK_enrollments_status', `"status" IN ('active', 'revoked')`)
@Check(
  'CHK_enrollments_revoked_state',
  `("status" = 'active') = ("revokedAt" IS NULL)`,
)
export class Enrollment {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_enrollments',
  })
  id: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_enrollments_user',
  })
  user: Relation<User>;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => Course, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'courseId',
    foreignKeyConstraintName: 'FK_enrollments_course',
  })
  course: Relation<Course>;

  @Column({ type: 'uuid' })
  courseId: string;

  @Column({ type: 'varchar', length: 16, default: 'active' })
  status: EnrollmentStatus;

  /** When the learner first gained access; survives revoke/reactivate. */
  @Column({
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  enrolledAt: Date;

  /** Set exactly while `status = 'revoked'` (see CHK_enrollments_revoked_state). */
  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
