import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from '../identity/users/user.entity.js';

/** Lifecycle of a course. Public discovery only exposes `published` rows. */
export const COURSE_STATUSES = ['draft', 'published', 'archived'] as const;

/** Course lifecycle value. */
export type CourseStatus = (typeof COURSE_STATUSES)[number];

/** Whether a published course is publicly discoverable or link-only. */
export const COURSE_VISIBILITIES = ['public', 'private'] as const;

/** Course visibility value. */
export type CourseVisibility = (typeof COURSE_VISIBILITIES)[number];

/**
 * A course owned by one account.
 *
 * `enrollmentCount` is a denormalized read model that the commerce phase will
 * maintain transactionally; it is never writable through the course API.
 * `publishedAt` records the last transition into `published` and gives public
 * discovery a stable ordering key.
 *
 * Deletion is soft (`deletedAt`) so financial and enrollment history added in
 * later phases keeps a valid course reference. The unique slug is therefore a
 * partial index over active rows only. Curriculum (ordered sections and
 * lessons) lives in its own tables and cascades from the course row.
 */
@Entity('courses')
@Index('uq_courses_slug_active', ['slug'], {
  unique: true,
  where: '"deletedAt" IS NULL',
})
@Index('idx_courses_owner_created_at', ['ownerId', 'createdAt', 'id'])
@Index('idx_courses_status_visibility_created_at', [
  'status',
  'visibility',
  'createdAt',
  'id',
])
@Index('idx_courses_created_at_id', ['createdAt', 'id'])
// `%term%` admin search uses trigram GIN indexes created by the migration;
// `synchronize: false` keeps schema sync from dropping them.
@Index('idx_courses_title_trgm', { synchronize: false })
@Index('idx_courses_slug_trgm', { synchronize: false })
@Check('CHK_courses_status', `"status" IN ('draft', 'published', 'archived')`)
@Check('CHK_courses_visibility', `"visibility" IN ('public', 'private')`)
@Check('CHK_courses_price_nonnegative', `"priceCents" >= 0`)
@Check('CHK_courses_enrollment_nonnegative', `"enrollmentCount" >= 0`)
@Check('CHK_courses_duration_nonnegative', `"durationSeconds" >= 0`)
export class Course {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'ownerId',
    foreignKeyConstraintName: 'FK_courses_owner',
  })
  owner: Relation<User>;

  @Column({ type: 'uuid' })
  ownerId: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 120 })
  slug: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  /** Public URL of the uploaded cover image; null keeps the generated card. */
  @Column({ type: 'varchar', length: 2048, nullable: true })
  coverImageUrl: string | null;

  /** Price in USD cents; the wallet uses the same integer representation. */
  @Column({ type: 'int', default: 0 })
  priceCents: number;

  @Column({ type: 'varchar', length: 16, default: 'public' })
  visibility: CourseVisibility;

  @Column({ type: 'varchar', length: 16, default: 'draft' })
  status: CourseStatus;

  /** Denormalized count maintained by the enrollment flow (later phase). */
  @Column({ type: 'int', default: 0 })
  enrollmentCount: number;

  /** Sum of every lesson duration; maintained by the curriculum service. */
  @Column({ type: 'int', default: 0 })
  durationSeconds: number;

  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
