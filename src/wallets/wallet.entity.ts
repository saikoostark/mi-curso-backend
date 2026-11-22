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

/** The only supported wallet currency in this deployment. */
export const WALLET_CURRENCY = 'USD';

/**
 * A learner's USD wallet.
 *
 * `balanceCents` is a cached projection of the double-entry journal: the
 * authoritative state lives in `ledger_postings`, and deferred database
 * triggers reconcile this column against the sum of the owner's postings at
 * every commit. Postgres returns `bigint` as a string, so the value travels as
 * a decimal string and arithmetic happens in `BigInt`.
 */
@Entity('wallets')
@Index('UQ_wallets_user_id', ['userId'], { unique: true })
@Check('CHK_wallets_balance_nonnegative', '"balanceCents" >= 0')
@Check('CHK_wallets_currency', `"currency" = 'USD'`)
export class Wallet {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_wallets',
  })
  id: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_wallets_user',
  })
  user: Relation<User>;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 3, default: WALLET_CURRENCY })
  currency: string;

  /** Cached balance in USD cents; reconciled against the journal by triggers. */
  @Column({ type: 'bigint', default: '0' })
  balanceCents: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
