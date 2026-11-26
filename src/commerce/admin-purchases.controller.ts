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
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { paginated } from '../common/http/api-response.js';
import { ApiStandardErrors } from '../common/http/api-standard-errors.decorator.js';
import { requireIdempotencyKey } from '../common/http/idempotency.js';
import { buildPaginationMeta } from '../common/http/pagination.js';
import {
  CurrentUser,
  type AuthenticatedUser,
} from '../identity/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../identity/guards/jwt-auth.guard.js';
import { CommerceReadService } from './commerce-read.service.js';
import { CommerceService } from './commerce.service.js';
import { CanReadPurchases, CanRefundPurchases } from './commerce.guards.js';
import {
  ListAdminPurchasesQueryDto,
  PurchaseResponseDto,
  RefundPurchaseDto,
} from './dto/purchase.dto.js';

/**
 * Administrative purchase management (`/admin/purchases`).
 *
 * Refunds reverse a completed purchase atomically: the wallet is credited
 * from `system:course_revenue`, the durable enrollment is revoked and the
 * purchase row records the refund. The required `Idempotency-Key` makes
 * replays of the same command safe; a different key on a refunded purchase
 * answers 409.
 */
@ApiTags('Admin commerce')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@UseGuards(JwtAuthGuard)
@Controller('admin/purchases')
export class AdminPurchasesController {
  constructor(
    private readonly commerce: CommerceService,
    private readonly reads: CommerceReadService,
  ) {}

  /**
   * Lists purchases across the platform.
   *
   * @param query - Paging, status filter, search and whitelisted sorting.
   */
  @Get()
  @UseGuards(CanReadPurchases)
  @ApiOperation({ summary: 'List purchases' })
  async list(@Query() query: ListAdminPurchasesQueryDto) {
    const { items, total } = await this.reads.listAll({
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
      status: query.status,
      search: query.search,
      sort: query.sort,
      order: query.order,
    });

    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * Refunds one purchase.
   *
   * @param purchaseId - The completed purchase row.
   * @param dto - Optional refund reason.
   * @param idempotencyKey - Required deduplication header.
   * @param actor - Admin issuing the refund.
   */
  @Post(':purchaseId/refund')
  @UseGuards(CanRefundPurchases)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Client-generated key; replays return the original outcome.',
  })
  @ApiOperation({ summary: 'Refund a purchase' })
  @ApiOkResponse({ type: PurchaseResponseDto })
  async refund(
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @Body() dto: RefundPurchaseDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.commerce.refund(
      actor,
      purchaseId,
      requireIdempotencyKey(idempotencyKey),
      dto.reason,
    );
  }
}
