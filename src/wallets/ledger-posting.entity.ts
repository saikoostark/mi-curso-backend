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
import { LedgerAccount } from './ledger-account.entity.js';
import { LedgerTransaction } from './ledger-transaction.entity.js';

/**
 * One signed leg of a ledger transaction, in the transaction's minor unit.
 *
 * Positive amounts debit the account (increase a wallet balance), negative
 * amounts credit it. A transaction's postings must sum to zero; the database
 * enforces this with a deferred constraint trigger, and rows are immutable.
 */
@Entity('ledger_postings')
@Index('idx_ledger_postings_transaction_id', ['transactionId'])
@Index('idx_ledger_postings_account_id', ['accountId'])
@Check('CHK_ledger_postings_amount_nonzero', '"amountCents" <> 0')
@Check('CHK_ledger_postings_currency', `"currency" = 'USD'`)
export class LedgerPosting {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_ledger_postings',
  })
  id: string;

  @ManyToOne(() => LedgerTransaction, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'transactionId',
    foreignKeyConstraintName: 'FK_ledger_postings_transaction',
  })
  transaction: Relation<LedgerTransaction>;

  @Column({ type: 'uuid' })
  transactionId: string;

  @ManyToOne(() => LedgerAccount, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'accountId',
    foreignKeyConstraintName: 'FK_ledger_postings_account',
  })
  account: Relation<LedgerAccount>;

  @Column({ type: 'uuid' })
  accountId: string;

  /** Signed amount in cents; never zero. */
  @Column({ type: 'bigint' })
  amountCents: string;

  @Column({ type: 'varchar', length: 3, default: 'USD' })
  currency: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
