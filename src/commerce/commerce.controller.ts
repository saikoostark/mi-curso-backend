import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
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
import {
  ListMyPurchasesQueryDto,
  PurchaseResponseDto,
} from './dto/purchase.dto.js';
import { PurchaseView } from './purchase.view.js';
import { EnrollCourseDto } from '../coupons/dto/coupon.dto.js';

/**
 * Learner commerce surface.
 *
 * `POST /courses/:id/enrollment` acquires a published public course: free
 * courses enroll directly, paid ones are debited from the wallet. The route
 * lives under `/courses` for client ergonomics but is owned by the commerce
 * module (the courses module stays write-free). `GET /purchases/mine` is the
 * learner's payment history.
 */
@ApiTags('Commerce')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@UseGuards(JwtAuthGuard)
@Controller()
export class CommerceController {
  constructor(
    private readonly commerce: CommerceService,
    private readonly reads: CommerceReadService,
  ) {}

  /**
   * Purchases (or freely enrolls in) a course for the caller.
   *
   * @param actor - Authenticated buyer.
   * @param courseId - Course id.
   * @param idempotencyKey - Required deduplication header.
   */
  @Post('courses/:courseId/enrollment')
  @HttpCode(201)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Client-generated key; replays return the original outcome.',
  })
  @ApiOperation({ summary: 'Purchase or enroll in a course' })
  @ApiCreatedResponse({ type: PurchaseResponseDto })
  async enroll(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: EnrollCourseDto,
  ) {
    return this.commerce.purchase(
      actor,
      courseId,
      requireIdempotencyKey(idempotencyKey),
      dto.couponCode,
    );
  }

  /**
   * Lists the caller's purchase history, newest first.
   *
   * @param query - Offset paging.
   */
  @Get('purchases/mine')
  @ApiOperation({ summary: 'List my purchases' })
  @ApiOkResponse({
    description: 'Paged purchase views.',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        data: {
          type: 'object',
          properties: {
            page: { type: 'array', items: { $ref: '#/components/schemas/PurchaseView' } },
          },
        },
      },
    },
  })
  async mine(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListMyPurchasesQueryDto,
  ) {
    const { items, total } = await this.reads.listMine(actor.id, {
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
    });

    return paginated(
      items as PurchaseView[],
      buildPaginationMeta(query.page, query.limit, total),
    );
  }
}
