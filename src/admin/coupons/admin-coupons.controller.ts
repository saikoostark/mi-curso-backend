import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { paginated } from '../../common/http/api-response.js';
import { ApiStandardErrors } from '../../common/http/api-standard-errors.decorator.js';
import type { MessageDataDto } from '../../common/http/message-response.dto.js';
import { MessageResponseDto } from '../../common/http/message-response.dto.js';
import {
  buildPaginationMeta,
} from '../../common/http/pagination.js';
import { CurrentUser } from '../../identity/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../identity/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../identity/guards/jwt-auth.guard.js';
import { CouponView } from '../../coupons/coupon.view.js';
import { CouponsService } from '../../coupons/coupons.service.js';
import {
  AdminCreateCouponDto,
  AdminListCouponsQueryDto,
  UpdateCouponDto,
} from '../../coupons/dto/coupon.dto.js';
import {
  CanCreateCoupons,
  CanDeleteCoupons,
  CanReadCoupons,
  CanUpdateCoupons,
} from './coupons.guards.js';

/**
 * Administrative coupon management (`/admin/coupons`).
 *
 * `GET` lists coupons across every course with optional course, search and
 * active filters; writes require the matching `coupons:*` capability. Course
 * owners use the course-scoped routes instead.
 */
@ApiTags('Admin coupons')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@UseGuards(JwtAuthGuard)
@Controller('admin/coupons')
export class AdminCouponsController {
  constructor(private readonly coupons: CouponsService) {}

  /**
   * Lists coupons across courses.
   *
   * @param query - Filters and paging.
   */
  @Get()
  @UseGuards(CanReadCoupons)
  @ApiOperation({ summary: 'List coupons' })
  @ApiOkResponse({ description: 'Paged coupon views.' })
  async list(@Query() query: AdminListCouponsQueryDto) {
    const { items, total } = await this.coupons.listAdmin({
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
      courseId: query.courseId,
      search: query.search,
      active: query.active,
    });
    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * Creates a coupon on any course.
   *
   * @param actor - Admin caller.
   * @param dto - Coupon fields plus the course id.
   */
  @Post()
  @UseGuards(CanCreateCoupons)
  @ApiOperation({ summary: 'Create a coupon on any course' })
  @ApiCreatedResponse({ type: CouponView })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: AdminCreateCouponDto,
  ) {
    return this.coupons.createAdmin(actor, dto.courseId, dto);
  }

  /**
   * Updates any coupon.
   *
   * @param couponId - Coupon id.
   * @param dto - Fields to change.
   */
  @Patch(':couponId')
  @UseGuards(CanUpdateCoupons)
  @ApiOperation({ summary: 'Update a coupon' })
  @ApiOkResponse({ type: CouponView })
  async update(
    @Param('couponId', ParseUUIDPipe) couponId: string,
    @Body() dto: UpdateCouponDto,
  ) {
    return this.coupons.updateAdmin(couponId, dto);
  }

  /**
   * Deletes any coupon.
   *
   * @param couponId - Coupon id.
   */
  @Delete(':couponId')
  @HttpCode(200)
  @UseGuards(CanDeleteCoupons)
  @ApiOperation({ summary: 'Delete a coupon' })
  @ApiOkResponse({ type: MessageResponseDto })
  async remove(
    @Param('couponId', ParseUUIDPipe) couponId: string,
  ): Promise<MessageDataDto> {
    await this.coupons.removeAdmin(couponId);
    return { message: 'Coupon deleted.' };
  }
}
