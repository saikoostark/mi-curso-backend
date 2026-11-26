import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiStandardErrors } from '../../common/http/api-standard-errors.decorator.js';
import { requireIdempotencyKey } from '../../common/http/idempotency.js';
import { buildPaginationMeta } from '../../common/http/pagination.js';
import { paginated } from '../../common/http/api-response.js';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../../identity/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../identity/guards/jwt-auth.guard.js';
import { ListWalletTransactionsQueryDto } from '../../wallets/dto/wallet.dto.js';
import { WalletResponseDto } from '../../wallets/dto/wallet-response.dto.js';
import { AdminWalletsService } from './admin-wallets.service.js';
import {
  CreditWalletResponseDto,
  ListAdminWalletsQueryDto,
} from './dto/admin-wallet.dto.js';
import { CanCreditWallets, CanReadWallets } from './wallets.guards.js';
import { CreditWalletDto } from '../../wallets/dto/wallet.dto.js';

/**
 * Administrative wallet management (`/admin/wallets`).
 *
 * Credits flow exclusively through `WalletSettlementService`; the required
 * `Idempotency-Key` header makes replays safe, and the same key can never
 * fund a different amount or user.
 */
@ApiTags('Admin wallet')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@UseGuards(JwtAuthGuard)
@Controller('admin/wallets')
export class AdminWalletsController {
  constructor(private readonly wallets: AdminWalletsService) {}

  /**
   * Lists every funded wallet, newest first by default.
   *
   * @param query - Paging, owner search and whitelisted sorting.
   */
  @Get()
  @UseGuards(CanReadWallets)
  @ApiOperation({ summary: 'List funded wallets' })
  async list(@Query() query: ListAdminWalletsQueryDto) {
    const { items, total } = await this.wallets.list(query);

    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * Reads any learner's wallet.
   *
   * @param userId - Wallet owner.
   */
  @Get(':userId')
  @UseGuards(CanReadWallets)
  @ApiOperation({ summary: 'Read any wallet' })
  @ApiOkResponse({ type: WalletResponseDto })
  async detail(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.wallets.walletForUser(userId);
  }

  /**
   * Lists any learner's journal events.
   *
   * @param userId - Wallet owner.
   * @param query - Offset paging.
   */
  @Get(':userId/transactions')
  @UseGuards(CanReadWallets)
  @ApiOperation({ summary: 'List any wallet transactions' })
  async transactions(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: ListWalletTransactionsQueryDto,
  ) {
    const { items, total } = await this.wallets.transactions(userId, {
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
    });

    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * Credits a learner wallet (the only funding adapter today).
   *
   * @param userId - Wallet owner.
   * @param dto - Amount in cents and reason.
   * @param idempotencyKey - Required deduplication header.
   * @param actor - Admin issuing the credit.
   */
  @Post(':userId/credits')
  @UseGuards(CanCreditWallets)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Client-generated key; replays return the original outcome.',
  })
  @ApiOperation({ summary: 'Credit a wallet' })
  @ApiCreatedResponse({ type: CreditWalletResponseDto })
  async credit(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: CreditWalletDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.wallets.credit(
      userId,
      dto,
      requireIdempotencyKey(idempotencyKey),
      actor.id,
    );
  }
}
