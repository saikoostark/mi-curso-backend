import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, FindOptionsWhere, IsNull } from 'typeorm';
import { COMMON_ERROR_CODES } from '../common/http/error-codes.js';
import { uniqueViolationConstraint } from '../database/unique-violation.js';
import { User } from '../identity/users/user.entity.js';
import {
  LedgerAccount,
  SYSTEM_FUNDING_ACCOUNT_CODE,
} from './ledger-account.entity.js';
import { LedgerPosting } from './ledger-posting.entity.js';
import { LedgerTransaction } from './ledger-transaction.entity.js';
import { Wallet } from './wallet.entity.js';
import { WalletTopup, WalletTopupSource } from './wallet-topup.entity.js';
import { WALLET_ERRORS } from './wallets.error-codes.js';
import { MAX_WALLET_AMOUNT_CENTS } from './wallet-money.js';

/** Database index enforcing one top-up per `(source, actor, key)` triple. */
const TOPUP_IDEMPOTENCY_INDEX = 'UQ_wallet_topups_idempotency';

/**
 * Everything a wallet increase needs, independent of where the money came
 * from. Today the only producer is the admin credit API; a future payment
 * provider webhook would verify its event and emit the same command, and the
 * settlement, journal and balance code below stays unchanged.
 */
export interface CreditWalletCommand {
  /** Wallet owner receiving the funds. */
  targetUserId: string;
  /** Positive amount in USD cents; arithmetic stays in `BigInt`. */
  amountCents: bigint;
  currency: 'USD';
  /** Human-readable reason stored on the journal transaction. */
  reason: string;
  /** Funding adapter producing this command. */
  source: WalletTopupSource;
  /** Admin user issuing the credit; null for automated provider settlement. */
  requestedById: string | null;
  /** Client-supplied deduplication key, unique per `(source, actor, key)`. */
  idempotencyKey: string;
  /** Optional provider checkout/payment reference, stored verbatim. */
  externalReference?: string | null;
}

/** Outcome of a settlement: the top-up, the resulting wallet and replay flag. */
export interface CreditWalletResult {
  topup: WalletTopup;
  wallet: Wallet | null;
  /** `true` when the idempotency key matched an earlier identical credit. */
  replayed: boolean;
}

/**
 * The single port through which wallet balances may increase.
 *
 * Each settlement writes one `wallet_topups` row, one balanced
 * `wallet_credit` journal transaction (user account `+`, funding account `-`)
 * and the cached-balance update inside one database transaction; deferred
 * ledger triggers validate the journal at commit.
 */
@Injectable()
export class WalletSettlementService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Applies a credit command idempotently.
   *
   * @param command - Validated settlement request.
   * @returns The top-up, the funded wallet and whether this was a replay.
   * @throws ConflictException when the idempotency key was reused for
   * different parameters.
   * @throws NotFoundException when the target user does not exist.
   */
  async credit(command: CreditWalletCommand): Promise<CreditWalletResult> {
    try {
      return await this.dataSource.transaction((manager) =>
        this.applyCredit(manager, command),
      );
    } catch (error) {
      // A concurrent replay aborts this transaction on the unique index; the
      // rolled-back connection may not be reused, so replay outside the
      // failed transaction.
      if (uniqueViolationConstraint(error) === TOPUP_IDEMPOTENCY_INDEX) {
        return this.replayCredit(command);
      }
      throw error;
    }
  }

  /** One-transaction settlement: top-up, journal, balance, mark credited. */
  private async applyCredit(
    manager: EntityManager,
    command: CreditWalletCommand,
  ): Promise<CreditWalletResult> {
    if (
      command.amountCents <= 0n ||
      command.amountCents > MAX_WALLET_AMOUNT_CENTS
    ) {
      throw new BadRequestException({
        code: WALLET_ERRORS.invalidCreditAmount,
        message:
          'Amount must be a positive integer of at most 100000000000 cents.',
      });
    }

    const target = await manager.getRepository(User).findOne({
      where: { id: command.targetUserId },
      select: { id: true },
    });
    if (!target) {
      throw new NotFoundException({
        code: WALLET_ERRORS.creditTargetNotFound,
        message: 'Credit target user not found.',
      });
    }

    const existing = await manager.getRepository(WalletTopup).findOne({
      where: this.topupLookup(command),
    });
    if (existing) {
      return this.replayFrom(manager, existing, command);
    }

    const wallet = await this.provisionWallet(manager, command.targetUserId);
    const userAccount = await this.requireAccount(manager, {
      walletId: wallet.id,
    });
    const fundingAccount = await this.requireAccount(manager, {
      systemCode: SYSTEM_FUNDING_ACCOUNT_CODE,
    });

    const topups = manager.getRepository(WalletTopup);
    const topup = await topups.save(
      topups.create({
        targetUserId: command.targetUserId,
        requestedById: command.requestedById,
        source: command.source,
        status: 'pending',
        amountCents: command.amountCents.toString(),
        currency: command.currency,
        reason: command.reason,
        idempotencyKey: command.idempotencyKey,
        externalReference: command.externalReference ?? null,
      }),
    );

    const transactions = manager.getRepository(LedgerTransaction);
    const transaction = await transactions.save(
      transactions.create({
        kind: 'wallet_credit',
        topupId: topup.id,
        actorUserId: command.requestedById,
        targetUserId: command.targetUserId,
        description: command.reason,
      }),
    );

    const postings = manager.getRepository(LedgerPosting);
    await postings.save(
      postings.create({
        transactionId: transaction.id,
        accountId: userAccount.id,
        amountCents: command.amountCents.toString(),
        currency: command.currency,
      }),
    );
    await postings.save(
      postings.create({
        transactionId: transaction.id,
        accountId: fundingAccount.id,
        amountCents: (-command.amountCents).toString(),
        currency: command.currency,
      }),
    );

    await manager
      .getRepository(Wallet)
      .increment(
        { id: wallet.id },
        'balanceCents',
        command.amountCents.toString(),
      );
    const funded = await manager
      .getRepository(Wallet)
      .findOne({ where: { id: wallet.id } });

    topup.status = 'credited';
    topup.creditedTransactionId = transaction.id;
    await topups.save(topup);

    return { topup, wallet: funded, replayed: false };
  }

  /** Replays a committed credit after the unique index aborted this attempt. */
  private async replayCredit(
    command: CreditWalletCommand,
  ): Promise<CreditWalletResult> {
    const topup = await this.dataSource.getRepository(WalletTopup).findOne({
      where: this.topupLookup(command),
    });
    if (!topup) {
      throw new ConflictException({
        code: COMMON_ERROR_CODES.idempotencyKeyReused,
        message: 'The Idempotency-Key is already being settled. Retry shortly.',
      });
    }

    return this.replayFrom(this.dataSource.manager, topup, command);
  }

  /** Lookup predicate matching the `(source, actor, key)` unique index. */
  private topupLookup(
    command: CreditWalletCommand,
  ): FindOptionsWhere<WalletTopup> {
    return {
      source: command.source,
      requestedById: command.requestedById ?? IsNull(),
      idempotencyKey: command.idempotencyKey,
    };
  }

  /** Same key + same parameters replays; any difference is a conflict. */
  private async replayFrom(
    manager: EntityManager,
    topup: WalletTopup,
    command: CreditWalletCommand,
  ): Promise<CreditWalletResult> {
    if (
      topup.targetUserId !== command.targetUserId ||
      BigInt(topup.amountCents) !== command.amountCents ||
      topup.currency !== command.currency
    ) {
      throw new ConflictException({
        code: COMMON_ERROR_CODES.idempotencyKeyReused,
        message:
          'The Idempotency-Key was already used for a different wallet credit.',
      });
    }

    const wallet = await manager
      .getRepository(Wallet)
      .findOne({ where: { userId: command.targetUserId } });

    return { topup, wallet, replayed: true };
  }

  /**
   * Lazily provisions the wallet and its ledger account, then locks the
   * wallet row. The `orIgnore` inserts make concurrent first-credits safe:
   * the loser simply falls through to locking the winner's row.
   */
  private async provisionWallet(
    manager: EntityManager,
    userId: string,
  ): Promise<Wallet> {
    await manager
      .createQueryBuilder()
      .insert()
      .into(Wallet)
      .values({ userId, currency: 'USD', balanceCents: '0' })
      .orIgnore()
      .execute();

    const wallet = await manager.getRepository(Wallet).findOne({
      where: { userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!wallet) {
      throw new InternalServerErrorException({
        code: WALLET_ERRORS.creditTargetNotFound,
        message: 'Wallet provisioning failed.',
      });
    }

    await manager
      .createQueryBuilder()
      .insert()
      .into(LedgerAccount)
      .values({ walletId: wallet.id, kind: 'user_wallet', currency: 'USD' })
      .orIgnore()
      .execute();

    return wallet;
  }

  /** Fetches a ledger account by its identifying columns. */
  private async requireAccount(
    manager: EntityManager,
    where: { walletId: string } | { systemCode: string },
  ): Promise<LedgerAccount> {
    const account = await manager
      .getRepository(LedgerAccount)
      .findOne({ where });
    if (!account) {
      throw new InternalServerErrorException({
        code: WALLET_ERRORS.fundingAccountMissing,
        message: 'Required ledger account is unavailable.',
      });
    }

    return account;
  }
}
