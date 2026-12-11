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

/** Coupon discount kinds. */
export const COUPON_TYPES = ['percent', 'fixed'] as const;

/** Coupon discount kind. */
export type CouponType = (typeof COUPON_TYPES)[number];

/**
 * One discount code scoped to a single course.
 *
 * A percent coupon stores 1-100 in `value`; a fixed coupon stores USD cents.
 * Codes are normalized to uppercase and unique per course. Redemption counts
 * are maintained transactionally with `coupon_redemptions`, and `maxRedemptions`
 * caps the total number of successful uses.
 */
@Entity('coupons')
@Index('uq_coupons_course_code', ['courseId', 'code'], { unique: true })
@Index('idx_coupons_course_created_at', ['courseId', 'createdAt', 'id'])
@Check('CHK_coupons_type', `"type" IN ('percent', 'fixed')`)
@Check('CHK_coupons_value_positive', '"value" > 0')
@Check(
  'CHK_coupons_percent_range',
  `"type" <> 'percent' OR "value" <= 100`,
)
@Check(
  'CHK_coupons_max_redemptions',
  '"maxRedemptions" IS NULL OR "maxRedemptions" > 0',
)
@Check('CHK_coupons_redemption_count', '"redemptionCount" >= 0')
export class Coupon {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_coupons' })
  id: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'courseId',
    foreignKeyConstraintName: 'FK_coupons_course',
  })
  course: Relation<Course>;

  @Column({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'createdById',
    foreignKeyConstraintName: 'FK_coupons_created_by',
  })
  createdBy: Relation<User>;

  @Column({ type: 'uuid' })
  createdById: string;

  /** Uppercase code the buyer types, unique per course. */
  @Column({ type: 'varchar', length: 64 })
  code: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 16 })
  type: CouponType;

  /** Percent 1-100, or USD cents for a fixed discount. */
  @Column({ type: 'int' })
  value: number;

  @Column({ type: 'boolean', default: true })
  active: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  startsAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ type: 'int', nullable: true })
  maxRedemptions: number | null;

  @Column({ type: 'int', default: 0 })
  redemptionCount: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
