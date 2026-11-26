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
import { Enrollment } from '../enrollments/enrollment.entity.js';
import { LedgerTransaction } from '../wallets/ledger-transaction.entity.js';
import { User } from '../identity/users/user.entity.js';

/** Purchase lifecycle. A refunded purchase never returns to `completed`. */
export const PURCHASE_STATUSES = ['completed', 'refunded'] as const;

/** Purchase status value. */
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

/**
 * One acquisition of one course by one learner.
 *
 * Purchases are payment history: a refund flips the row (it is never deleted)
 * and a later repurchase inserts a new row, so `(buyerId, courseId)` may
 * repeat across time while the durable entitlement stays unique in
 * `enrollments`. Free acquisitions are recorded too (amount `0`, no journal
 * transaction) so one table answers "how did this learner get in".
 *
 * All money columns are USD cents as decimal strings; the journal link is
 * one-to-one in the direction purchase → transactions, mirroring the
 * `wallet_topups.creditedTransactionId` pattern.
 */
@Entity('purchases')
@Index('idx_purchases_buyer_created_at_id', ['buyerId', 'createdAt', 'id'])
@Index('idx_purchases_course_created_at_id', ['courseId', 'createdAt', 'id'])
@Index('idx_purchases_status_created_at_id', ['status', 'createdAt', 'id'])
@Index('UQ_purchases_idempotency', ['buyerId', 'idempotencyKey'], {
  unique: true,
})
@Index('UQ_purchases_purchase_transaction', ['purchaseTransactionId'], {
  unique: true,
})
@Index('UQ_purchases_refund_transaction', ['refundTransactionId'], {
  unique: true,
})
@Check(
  'CHK_purchases_status',
  `"status" IN ('completed', 'refunded')`,
)
@Check('CHK_purchases_refunded_state', `("status" = 'refunded') = ("refundedAt" IS NOT NULL)`)
@Check('CHK_purchases_amount_nonnegative', '"amountCents" >= 0')
@Check('CHK_purchases_currency', `"currency" = 'USD'`)
@Check(
  'CHK_purchases_paid_has_transaction',
  `("amountCents" = 0) = ("purchaseTransactionId" IS NULL)`,
)
export class Purchase {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_purchases',
  })
  id: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'buyerId',
    foreignKeyConstraintName: 'FK_purchases_buyer',
  })
  buyer: Relation<User>;

  @Column({ type: 'uuid' })
  buyerId: string;

  /** Course owner at purchase time; kept for future creator settlement. */
  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sellerId',
    foreignKeyConstraintName: 'FK_purchases_seller',
  })
  seller: Relation<User>;

  @Column({ type: 'uuid' })
  sellerId: string;

  @ManyToOne(() => Course, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'courseId',
    foreignKeyConstraintName: 'FK_purchases_course',
  })
  course: Relation<Course>;

  @Column({ type: 'uuid' })
  courseId: string;

  /** Durable enrollment row this payment (or free grant) activated. */
  @ManyToOne(() => Enrollment, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'enrollmentId',
    foreignKeyConstraintName: 'FK_purchases_enrollment',
  })
  enrollment: Relation<Enrollment>;

  @Column({ type: 'uuid' })
  enrollmentId: string;

  /** Price paid in USD cents; the course price may change afterwards. */
  @Column({ type: 'bigint', default: '0' })
  amountCents: string;

  @Column({ type: 'varchar', length: 3, default: 'USD' })
  currency: string;

  @Column({ type: 'varchar', length: 16, default: 'completed' })
  status: PurchaseStatus;

  /** Client deduplication key; unique per buyer. */
  @Column({ type: 'varchar', length: 255 })
  idempotencyKey: string;

  @ManyToOne(() => LedgerTransaction, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'purchaseTransactionId',
    foreignKeyConstraintName: 'FK_purchases_purchase_transaction',
  })
  purchaseTransaction: Relation<LedgerTransaction> | null;

  @Column({ type: 'uuid', nullable: true })
  purchaseTransactionId: string | null;

  @ManyToOne(() => LedgerTransaction, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'refundTransactionId',
    foreignKeyConstraintName: 'FK_purchases_refund_transaction',
  })
  refundTransaction: Relation<LedgerTransaction> | null;

  @Column({ type: 'uuid', nullable: true })
  refundTransactionId: string | null;

  /** Admin who refunded; null until `status = 'refunded'`. */
  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'refundedById',
    foreignKeyConstraintName: 'FK_purchases_refunded_by',
  })
  refundedBy: Relation<User> | null;

  @Column({ type: 'uuid', nullable: true })
  refundedById: string | null;

  /** Idempotency key of the accepted refund command. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  refundIdempotencyKey: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  refundReason: string | null;

  /** Set exactly while `status = 'refunded'`. */
  @Column({ type: 'timestamptz', nullable: true })
  refundedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
