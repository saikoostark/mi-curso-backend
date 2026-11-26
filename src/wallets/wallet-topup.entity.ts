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
import { User } from '../identity/users/user.entity.js';
import { LedgerTransaction } from './ledger-transaction.entity.js';

/**
 * Funding sources. Only `admin_manual` has an adapter today; the lifecycle and
 * external reference exist so a future payment-provider webhook can settle
 * through the same `WalletSettlementService.credit()` command without schema
 * changes.
 */
export const WALLET_TOPUP_SOURCES = [
  'admin_manual',
  'payment_provider',
] as const;

/** Top-up funding source. */
export type WalletTopupSource = (typeof WALLET_TOPUP_SOURCES)[number];

/** Top-up lifecycle. The admin flow goes `pending → credited` atomically. */
export const WALLET_TOPUP_STATUSES = [
  'pending',
  'credited',
  'failed',
  'canceled',
] as const;

/** Top-up status. */
export type WalletTopupStatus = (typeof WALLET_TOPUP_STATUSES)[number];

/**
 * One funding request against a learner wallet.
 *
 * `(source, requestedById, idempotencyKey)` is unique in the database, so a
 * replayed admin credit cannot add money twice even under concurrency. A
 * credited top-up points at its `wallet_credit` ledger transaction and the
 * transaction points back at the top-up.
 */
@Entity('wallet_topups')
@Index('idx_wallet_topups_target_created_at_id', [
  'targetUserId',
  'createdAt',
  'id',
])
@Index(
  'UQ_wallet_topups_idempotency',
  ['source', 'requestedById', 'idempotencyKey'],
  {
    unique: true,
  },
)
@Index('UQ_wallet_topups_credited_transaction', ['creditedTransactionId'], {
  unique: true,
})
@Check(
  'CHK_wallet_topups_source',
  `"source" IN ('admin_manual', 'payment_provider')`,
)
@Check(
  'CHK_wallet_topups_status',
  `"status" IN ('pending', 'credited', 'failed', 'canceled')`,
)
@Check('CHK_wallet_topups_amount_positive', '"amountCents" > 0')
@Check('CHK_wallet_topups_currency', `"currency" = 'USD'`)
@Check(
  'CHK_wallet_topups_credited_state',
  `("status" = 'credited') = ("creditedTransactionId" IS NOT NULL)`,
)
export class WalletTopup {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_wallet_topups',
  })
  id: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'targetUserId',
    foreignKeyConstraintName: 'FK_wallet_topups_target_user',
  })
  targetUser: Relation<User>;

  @Column({ type: 'uuid' })
  targetUserId: string;

  /** Admin who issued the credit; null for a future provider settlement. */
  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'requestedById',
    foreignKeyConstraintName: 'FK_wallet_topups_requested_by',
  })
  requestedBy: Relation<User> | null;

  @Column({ type: 'uuid', nullable: true })
  requestedById: string | null;

  @Column({ type: 'varchar', length: 24, default: 'admin_manual' })
  source: WalletTopupSource;

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status: WalletTopupStatus;

  /** Requested credit in USD cents; always positive. */
  @Column({ type: 'bigint' })
  amountCents: string;

  @Column({ type: 'varchar', length: 3, default: 'USD' })
  currency: string;

  @Column({ type: 'varchar', length: 500 })
  reason: string;

  @Column({ type: 'varchar', length: 255 })
  idempotencyKey: string;

  /** Provider checkout/payment identifier; unused today, reserved for adapters. */
  @Column({ type: 'varchar', length: 512, nullable: true })
  externalReference: string | null;

  @ManyToOne(() => LedgerTransaction, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'creditedTransactionId',
    foreignKeyConstraintName: 'FK_wallet_topups_credited_transaction',
  })
  creditedTransaction: Relation<LedgerTransaction> | null;

  @Column({ type: 'uuid', nullable: true })
  creditedTransactionId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
