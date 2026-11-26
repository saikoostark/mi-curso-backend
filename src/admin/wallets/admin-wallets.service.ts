import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';
import { DataSource } from 'typeorm';
import { UserProfile } from '../../identity/users/user-profile.entity.js';
import { User } from '../../identity/users/user.entity.js';
import { CreditWalletDto } from '../../wallets/dto/wallet.dto.js';
import { WalletSettlementService } from '../../wallets/wallet-settlement.service.js';
import { WalletsReadService } from '../../wallets/wallets-read.service.js';
import { Wallet } from '../../wallets/wallet.entity.js';
import {
  WalletTransactionView,
  WalletView,
} from '../../wallets/wallet.view.js';
import { WALLET_ERRORS } from '../../wallets/wallets.error-codes.js';
import { parseWalletAmountCents } from '../../wallets/wallet-money.js';
import {
  AdminWalletRowView,
  ListAdminWalletsQueryDto,
  TopupView,
  toTopupView,
} from './dto/admin-wallet.dto.js';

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

  /**
   * Lists every funded wallet with its (live) owner summary.
   *
   * Only provisioned wallets appear: an unfunded account has no row and reads
   * as zero, so it has nothing to review here. Soft-deleted owners are hidden.
   *
   * @param options - Offset paging, search and whitelisted sorting.
   * @returns The page rows and the total count.
   */
  async list(
    options: ListAdminWalletsQueryDto,
  ): Promise<{ items: AdminWalletRowView[]; total: number }> {
    const direction = (options.order ?? 'desc').toUpperCase() as 'ASC' | 'DESC';
    const sorted = this.applyFilters(options)
      .orderBy(
        ADMIN_WALLET_SORT_COLUMNS[options.sort ?? 'createdAt'],
        direction,
      )
      .addOrderBy('wallet.id', direction);

    const [rows, total] = await Promise.all([
      sorted
        .select([
          'wallet.id AS "walletId"',
          'wallet.userId AS "userId"',
          'user.email AS "email"',
          'user.username AS "username"',
          'profile.firstName AS "firstName"',
          'profile.lastName AS "lastName"',
          'wallet.currency AS "currency"',
          'wallet.balanceCents AS "balanceCents"',
          'wallet.createdAt AS "createdAt"',
          'wallet.updatedAt AS "updatedAt"',
        ])
        .offset((options.page - 1) * options.limit)
        .limit(options.limit)
        .getRawMany<AdminWalletRowView>(),
      this.applyFilters(options).getCount(),
    ]);

    return { items: rows, total };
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

  /** Base projection query: funded wallets joined to live owners. */
  private applyFilters(
    options: ListAdminWalletsQueryDto,
  ): SelectQueryBuilder<Wallet> {
    const query = this.dataSource
      .getRepository(Wallet)
      .createQueryBuilder('wallet')
      .innerJoin(User, 'user', 'user.id = wallet.userId')
      .leftJoin(UserProfile, 'profile', 'profile.userId = user.id')
      .where('user.deletedAt IS NULL');

    if (options.search) {
      query.andWhere(
        `(user.email ILIKE :search ESCAPE '\\'` +
          ` OR user.username ILIKE :search ESCAPE '\\'` +
          ` OR profile.firstName ILIKE :search ESCAPE '\\'` +
          ` OR profile.lastName ILIKE :search ESCAPE '\\')`,
        { search: `%${escapeLike(options.search)}%` },
      );
    }

    return query;
  }
}

/** SQL expressions of the whitelisted admin wallet sort columns. */
const ADMIN_WALLET_SORT_COLUMNS: Record<
  NonNullable<ListAdminWalletsQueryDto['sort']>,
  string
> = {
  createdAt: 'wallet.createdAt',
  balance: 'wallet.balanceCents',
  email: 'user.email',
};

/** Escapes LIKE/ILIKE wildcards so user input matches literally. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}
