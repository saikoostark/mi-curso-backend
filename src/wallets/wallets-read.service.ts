import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LedgerAccount } from './ledger-account.entity.js';
import { LedgerPosting } from './ledger-posting.entity.js';
import { Wallet } from './wallet.entity.js';
import { WalletTransactionView, WalletView } from './wallet.view.js';

/** A page of wallet journal rows. */
export interface WalletTransactionPage {
  items: WalletTransactionView[];
  total: number;
}

/**
 * Wallet read projections.
 *
 * Reads never provision wallets: a user without a row simply sees a zero
 * balance and an empty journal, which keeps `GET /wallet` side-effect free.
 */
@Injectable()
export class WalletsReadService {
  constructor(
    @InjectRepository(Wallet)
    private readonly wallets: Repository<Wallet>,
    @InjectRepository(LedgerAccount)
    private readonly accounts: Repository<LedgerAccount>,
    @InjectRepository(LedgerPosting)
    private readonly postings: Repository<LedgerPosting>,
  ) {}

  /** @param userId - Wallet owner. @returns Zero-based view when unprovisioned. */
  async walletForUser(userId: string): Promise<WalletView> {
    const wallet = await this.wallets.findOne({ where: { userId } });

    return {
      walletId: wallet?.id ?? null,
      userId,
      currency: wallet?.currency ?? 'USD',
      balanceCents: wallet?.balanceCents ?? '0',
    };
  }

  /**
   * Lists the journal events that touched the user's wallet account.
   *
   * @param userId - Wallet owner.
   * @param options - Offset paging window.
   * @returns Transactions newest first, with the wallet-side signed amount.
   */
  async listTransactions(
    userId: string,
    options: { offset: number; limit: number },
  ): Promise<WalletTransactionPage> {
    const wallet = await this.wallets.findOne({ where: { userId } });
    if (!wallet) {
      return { items: [], total: 0 };
    }

    const account = await this.accounts.findOne({
      where: { walletId: wallet.id },
    });
    if (!account) {
      return { items: [], total: 0 };
    }

    const [rows, total] = await this.postings
      .createQueryBuilder('posting')
      .leftJoinAndSelect('posting.transaction', 'transaction')
      .where('posting.accountId = :accountId', { accountId: account.id })
      .orderBy('transaction.createdAt', 'DESC')
      .addOrderBy('transaction.id', 'DESC')
      .skip(options.offset)
      .take(options.limit)
      .getManyAndCount();

    return {
      items: rows.map((posting) => ({
        id: posting.transactionId,
        kind: posting.transaction.kind,
        amountCents: posting.amountCents,
        currency: posting.currency,
        description: posting.transaction.description,
        createdAt: posting.transaction.createdAt,
      })),
      total,
    };
  }
}
