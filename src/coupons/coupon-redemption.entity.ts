import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Course } from '../courses/course.entity.js';
import { Purchase } from '../commerce/purchase.entity.js';
import { User } from '../identity/users/user.entity.js';
import { Coupon } from './coupon.entity.js';

/**
 * One learner's successful use of one coupon.
 *
 * The `(couponId, userId)` unique index makes a coupon single-use per learner,
 * and the row links the discount to the purchase that applied it so refunds can
 * release the usage.
 */
@Entity('coupon_redemptions')
@Index('uq_coupon_redemptions_coupon_user', ['couponId', 'userId'], {
  unique: true,
})
@Index('idx_coupon_redemptions_purchase', ['purchaseId'])
@Check(
  'CHK_coupon_redemptions_discount_nonnegative',
  '"discountCents" >= 0',
)
export class CouponRedemption {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_coupon_redemptions',
  })
  id: string;

  @ManyToOne(() => Coupon, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'couponId',
    foreignKeyConstraintName: 'FK_coupon_redemptions_coupon',
  })
  coupon: Relation<Coupon>;

  @Column({ type: 'uuid' })
  couponId: string;

  @ManyToOne(() => Course, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'courseId',
    foreignKeyConstraintName: 'FK_coupon_redemptions_course',
  })
  course: Relation<Course>;

  @Column({ type: 'uuid' })
  courseId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_coupon_redemptions_user',
  })
  user: Relation<User>;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => Purchase, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'purchaseId',
    foreignKeyConstraintName: 'FK_coupon_redemptions_purchase',
  })
  purchase: Relation<Purchase> | null;

  @Column({ type: 'uuid', nullable: true })
  purchaseId: string | null;

  /** Discount in USD cents as a decimal string (bigint safety). */
  @Column({ type: 'bigint', default: '0' })
  discountCents: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
