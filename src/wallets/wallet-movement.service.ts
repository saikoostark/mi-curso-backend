import { InternalServerErrorException, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { WALLET_ERRORS } from './wallets.error-codes.js';
import {
  LedgerAccount,
  SYSTEM_COURSE_REVENUE_ACCOUNT_CODE,
} from './ledger-account.entity.js';
import { LedgerPosting } from './ledger-posting.entity.js';
import { LedgerTransaction } from './ledger-transaction.entity.js';
import { Wallet } from './wallet.entity.js';

/** A wallet↔revenue transfer leg pair plus the metadata both kinds share. */
interface MovementCommand {
  buyerUserId: string;
  /** Locked wallet row of the buyer; a missing wallet reads as zero. */
  wallet: Wallet | null;
  amountCents: bigint;
  actorUserId: string;
  description: string;
}

/** Outcome of a purchase debit: the journal row, or the shortfall reason. */
export type PurchasePostingResult =
  | { ok: true; transaction: LedgerTransaction }
  | { ok: false; reason: 'insufficient_funds'; balanceCents: string };

/**
 * Manager-scoped wallet movements for the commerce phase.
 *
 * `WalletSettlementService` remains the only way funds enter a wallet from
 * outside; purchases and refunds move money between a learner wallet and the
 * `system:course_revenue` account. Callers (the commerce service) own the
 * surrounding database transaction and lock the buyer wallet before calling,
 * so the journal, the cached balance, the enrollment flip and the purchase row
 * commit atomically; the deferred ledger triggers validate
 * balance-equals-journal at commit exactly as for credits.
 */
@Injectable()
export class WalletMovementService {
  /**
   * Debits the buyer's wallet against course revenue, if funds allow.
   *
   * @param manager - Transaction entity manager of the calling use case.
   * @param command - Buyer wallet (already locked), amount and description.
   */
  async postPurchase(
    manager: EntityManager,
    command: MovementCommand,
  ): Promise<PurchasePostingResult> {
    const { wallet } = command;
    if (!wallet || BigInt(wallet.balanceCents) < command.amountCents) {
      return {
        ok: false,
        reason: 'insufficient_funds',
        balanceCents: wallet?.balanceCents ?? '0',
      };
    }

    const transaction = await this.postTransfer(manager, command, {
      kind: 'course_purchase',
      fromAccount: { walletId: wallet.id },
      toAccount: { systemCode: SYSTEM_COURSE_REVENUE_ACCOUNT_CODE },
    });

    await manager
      .getRepository(Wallet)
      .decrement(
        { id: wallet.id },
        'balanceCents',
        command.amountCents.toString(),
      );

    return { ok: true, transaction };
  }

  /**
   * Credits the buyer's wallet from course revenue.
   *
   * @param manager - Transaction entity manager of the calling use case.
   * @param command - Buyer wallet (already locked), amount and description.
   */
  async postRefund(
    manager: EntityManager,
    command: MovementCommand,
  ): Promise<LedgerTransaction> {
    // A paid purchase only ever succeeded against a funded wallet and wallets
    // are never deleted, so a missing wallet here means corrupted state.
    const wallet = command.wallet;
    if (!wallet) {
      throw new InternalServerErrorException({
        code: WALLET_ERRORS.walletMissingForRefund,
        message: 'Refund target wallet is unavailable.',
      });
    }

    const transaction = await this.postTransfer(manager, command, {
      kind: 'course_refund',
      fromAccount: { systemCode: SYSTEM_COURSE_REVENUE_ACCOUNT_CODE },
      toAccount: { walletId: wallet.id },
    });

    await manager
      .getRepository(Wallet)
      .increment(
        { id: wallet.id },
        'balanceCents',
        command.amountCents.toString(),
      );

    return transaction;
  }

  /** Writes one balanced two-leg journal transaction for the movement. */
  private async postTransfer(
    manager: EntityManager,
    command: MovementCommand,
    legs: {
      kind: 'course_purchase' | 'course_refund';
      fromAccount: { walletId: string } | { systemCode: string };
      toAccount: { walletId: string } | { systemCode: string };
    },
  ): Promise<LedgerTransaction> {
    const fromAccount = await this.requireAccount(manager, legs.fromAccount);
    const toAccount = await this.requireAccount(manager, legs.toAccount);

    const transactions = manager.getRepository(LedgerTransaction);
    const transaction = await transactions.save(
      transactions.create({
        kind: legs.kind,
        actorUserId: command.actorUserId,
        targetUserId: command.buyerUserId,
        description: command.description,
      }),
    );

    const postings = manager.getRepository(LedgerPosting);
    await postings.save(
      postings.create({
        transactionId: transaction.id,
        accountId: fromAccount.id,
        amountCents: (-command.amountCents).toString(),
        currency: 'USD',
      }),
    );
    await postings.save(
      postings.create({
        transactionId: transaction.id,
        accountId: toAccount.id,
        amountCents: command.amountCents.toString(),
        currency: 'USD',
      }),
    );

    return transaction;
  }

  /** Fetches a ledger account or fails with the revenue-account error. */
  private async requireAccount(
    manager: EntityManager,
    where: { walletId: string } | { systemCode: string },
  ): Promise<LedgerAccount> {
    const account = await manager
      .getRepository(LedgerAccount)
      .findOne({ where });
    if (!account) {
      throw new InternalServerErrorException({
        code: WALLET_ERRORS.revenueAccountMissing,
        message: 'Required ledger account is unavailable.',
      });
    }

    return account;
  }
}
