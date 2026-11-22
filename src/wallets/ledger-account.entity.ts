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
import { Wallet } from './wallet.entity.js';

/** Ledger account kinds: a user's wallet mirror or a platform-owned account. */
export const LEDGER_ACCOUNT_KINDS = ['user_wallet', 'system'] as const;

/** Ledger account kind. */
export type LedgerAccountKind = (typeof LEDGER_ACCOUNT_KINDS)[number];

/** System account every wallet credit debits (admin or future provider). */
export const SYSTEM_FUNDING_ACCOUNT_CODE = 'system:funding';

/** System account course purchases credit and refunds debit. */
export const SYSTEM_COURSE_REVENUE_ACCOUNT_CODE = 'system:course_revenue';

/**
 * An account that ledger postings reference.
 *
 * Every wallet has exactly one `user_wallet` account (unique `walletId`);
 * platform accounts are identified by a stable `systemCode` seeded through
 * migrations. The exclusivity check keeps the two kinds disjoint.
 */
@Entity('ledger_accounts')
@Index('UQ_ledger_accounts_wallet_id', ['walletId'], { unique: true })
@Index('UQ_ledger_accounts_system_code', ['systemCode'], { unique: true })
@Check(
  'CHK_ledger_accounts_kind',
  `"kind" IN ('user_wallet', 'system')`,
)
@Check(
  'CHK_ledger_accounts_currency',
  `"currency" = 'USD'`,
)
@Check(
  'CHK_ledger_accounts_exclusive',
  `("kind" = 'user_wallet' AND "walletId" IS NOT NULL AND "systemCode" IS NULL) OR ("kind" = 'system' AND "walletId" IS NULL AND "systemCode" IS NOT NULL)`,
)
export class LedgerAccount {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_ledger_accounts',
  })
  id: string;

  @ManyToOne(() => Wallet, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({
    name: 'walletId',
    foreignKeyConstraintName: 'FK_ledger_accounts_wallet',
  })
  wallet: Relation<Wallet> | null;

  @Column({ type: 'uuid', nullable: true })
  walletId: string | null;

  @Column({ type: 'varchar', length: 16 })
  kind: LedgerAccountKind;

  /** Stable code for system accounts (`system:funding`, ...); null otherwise. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  systemCode: string | null;

  @Column({ type: 'varchar', length: 3, default: 'USD' })
  currency: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
