import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User } from '../../identity/users/user.entity.js';
import { CreditWalletDto } from '../../wallets/dto/wallet.dto.js';
import { WalletSettlementService } from '../../wallets/wallet-settlement.service.js';
import { WalletsReadService } from '../../wallets/wallets-read.service.js';
import {
  WalletTransactionView,
  WalletView,
} from '../../wallets/wallet.view.js';
import { WALLET_ERRORS } from '../../wallets/wallets.error-codes.js';
import { parseWalletAmountCents } from '../../wallets/wallet-money.js';
import { TopupView, toTopupView } from './dto/admin-wallet.dto.js';

/** API-shaped outcome of an admin credit. */
export interface AdminCreditOutcome {
  topup: TopupView;
  wallet: WalletView;
  replayed: boolean;
}

/** Administrative wallet use cases (`/admin/wallets`). */
@Injectable()
export class AdminWalletsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly reads: WalletsReadService,
    private readonly settlement: WalletSettlementService,
  ) {}

  /**
   * Reads any learner's wallet.
   *
   * @param userId - Wallet owner.
   * @returns The wallet view (zero when unprovisioned).
   * @throws NotFoundException when the user does not exist.
   */
  async walletForUser(userId: string): Promise<WalletView> {
    await this.requireUser(userId);

    return this.reads.walletForUser(userId);
  }

  /**
   * Reads any learner's journal.
   *
   * @param userId - Wallet owner.
   * @param options - Offset paging window.
   * @throws NotFoundException when the user does not exist.
   */
  async transactions(
    userId: string,
    options: { offset: number; limit: number },
  ): Promise<{ items: WalletTransactionView[]; total: number }> {
    await this.requireUser(userId);

    return this.reads.listTransactions(userId, options);
  }

  /**
   * Issues an admin credit through the settlement port.
   *
   * @param userId - Wallet owner.
   * @param dto - Amount and reason.
   * @param idempotencyKey - Validated `Idempotency-Key` header.
   * @param actorId - Admin performing the credit.
   * @returns The settlement outcome (top-up, wallet, replay flag).
   * @throws BadRequestException when the amount string is malformed.
   */
  async credit(
    userId: string,
    dto: CreditWalletDto,
    idempotencyKey: string,
    actorId: string,
  ): Promise<AdminCreditOutcome> {
    const amountCents = parseWalletAmountCents(dto.amountCents);
    if (amountCents === null) {
      throw new BadRequestException({
        code: WALLET_ERRORS.invalidCreditAmount,
        message:
          'amountCents must be a positive integer string of at most 12 digits.',
      });
    }

    const result = await this.settlement.credit({
      targetUserId: userId,
      amountCents,
      currency: 'USD',
      reason: dto.reason,
      source: 'admin_manual',
      requestedById: actorId,
      idempotencyKey,
    });

    return {
      topup: toTopupView(result.topup),
      wallet: await this.reads.walletForUser(userId),
      replayed: result.replayed,
    };
  }

  /** Rejects unknown users before any wallet work happens. */
  private async requireUser(userId: string): Promise<void> {
    const count = await this.dataSource
      .getRepository(User)
      .countBy({ id: userId });
    if (count === 0) {
      throw new NotFoundException({
        code: WALLET_ERRORS.creditTargetNotFound,
        message: 'Wallet target user not found.',
      });
    }
  }
}
