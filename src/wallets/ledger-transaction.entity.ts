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
import { User } from '../identity/users/user.entity.js';
import { WalletTopup } from './wallet-topup.entity.js';

/**
 * Monetary event kinds. `wallet_credit` funds wallets (admin now, provider
 * later); purchase/refund kinds are consumed by the commerce phase.
 */
export const LEDGER_TRANSACTION_KINDS = [
  'wallet_credit',
  'course_purchase',
  'course_refund',
] as const;

/** Ledger transaction kind. */
export type LedgerTransactionKind =
  (typeof LEDGER_TRANSACTION_KINDS)[number];

/**
 * Header row of the append-only financial journal.
 *
 * Rows are never updated or deleted: database triggers reject both, and a
 * deferred constraint trigger enforces that the postings net to zero before
 * the transaction commits.
 */
@Entity('ledger_transactions')
@Index('idx_ledger_transactions_created_at_id', ['createdAt', 'id'])
@Index('UQ_ledger_transactions_topup', ['topupId'], { unique: true })
@Check(
  'CHK_ledger_transactions_kind',
  `"kind" IN ('wallet_credit', 'course_purchase', 'course_refund')`,
)
export class LedgerTransaction {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_ledger_transactions',
  })
  id: string;

  @Column({ type: 'varchar', length: 24 })
  kind: LedgerTransactionKind;

  /** Set exactly for `wallet_credit` transactions. */
  @ManyToOne(() => WalletTopup, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'topupId',
    foreignKeyConstraintName: 'FK_ledger_transactions_topup',
  })
  topup: Relation<WalletTopup> | null;

  @Column({ type: 'uuid', nullable: true })
  topupId: string | null;

  /** User whose action produced the event; null for automated settlement. */
  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'actorUserId',
    foreignKeyConstraintName: 'FK_ledger_transactions_actor',
  })
  actor: Relation<User> | null;

  @Column({ type: 'uuid', nullable: true })
  actorUserId: string | null;

  /** Wallet owner affected by the event. */
  @ManyToOne(() => User, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'targetUserId',
    foreignKeyConstraintName: 'FK_ledger_transactions_target_user',
  })
  targetUser: Relation<User> | null;

  @Column({ type: 'uuid', nullable: true })
  targetUserId: string | null;

  @Column({ type: 'varchar', length: 500 })
  description: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
