import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { paginated } from '../common/http/api-response.js';
import { ApiStandardErrors } from '../common/http/api-standard-errors.decorator.js';
import { buildPaginationMeta } from '../common/http/pagination.js';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../identity/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../identity/guards/jwt-auth.guard.js';
import { ListWalletTransactionsQueryDto } from './dto/wallet.dto.js';
import {
  WalletResponseDto,
  WalletTransactionListResponseDto,
} from './dto/wallet-response.dto.js';
import { WalletsReadService } from './wallets-read.service.js';

/**
 * Learner wallet surface (`/wallet`).
 *
 * Only the authenticated owner's wallet and journal are reachable here;
 * administrative reads and credits live under `/admin/wallets`.
 */
@ApiTags('Wallet')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@UseGuards(JwtAuthGuard)
@Controller('wallet')
export class WalletsController {
  constructor(private readonly reads: WalletsReadService) {}

  /** Reads the caller's balance; users without funding see zero. */
  @Get()
  @ApiOperation({ summary: 'Read my wallet' })
  @ApiOkResponse({ type: WalletResponseDto })
  async detail(@CurrentUser() actor: AuthenticatedUser) {
    return this.reads.walletForUser(actor.id);
  }

  /**
   * Lists the caller's journal events, newest first.
   *
   * @param query - Offset paging.
   */
  @Get('transactions')
  @ApiOperation({ summary: 'List my wallet transactions' })
  @ApiOkResponse({ type: WalletTransactionListResponseDto })
  async transactions(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListWalletTransactionsQueryDto,
  ) {
    const { items, total } = await this.reads.listTransactions(actor.id, {
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
    });

    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }
}
