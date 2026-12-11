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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiStandardErrors } from '../common/http/api-standard-errors.decorator.js';
import type { MessageDataDto } from '../common/http/message-response.dto.js';
import { MessageResponseDto } from '../common/http/message-response.dto.js';
import { CurrentUser } from '../identity/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../identity/guards/jwt-auth.guard.js';
import { CouponValidationView, CouponView } from './coupon.view.js';
import { CouponsService } from './coupons.service.js';
import {
  CreateCouponDto,
  UpdateCouponDto,
  ValidateCouponDto,
} from './dto/coupon.dto.js';

/**
 * Course coupon management for owners (`/courses/:courseId/coupons`).
 *
 * Ownership (or superuser) is enforced by `CoursesService.assertCanManage`.
 * Buyers preview a code through `POST .../validate`; redemption itself happens
 * inside the commerce enrollment transaction.
 */
@ApiTags('Course coupons')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@UseGuards(JwtAuthGuard)
@Controller('courses/:courseId/coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  /**
   * Lists the course's coupons.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   */
  @Get()
  @ApiOperation({ summary: 'List my course coupons' })
  @ApiOkResponse({ description: 'Coupons of this course.' })
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return { coupons: await this.coupons.listForOwner(actor, courseId) };
  }

  /**
   * Creates a coupon.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param dto - Coupon fields.
   */
  @Post()
  @ApiOperation({ summary: 'Create a course coupon' })
  @ApiCreatedResponse({ type: CouponView })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: CreateCouponDto,
  ) {
    return this.coupons.createForOwner(actor, courseId, dto);
  }

  /**
   * Updates a coupon.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param couponId - Coupon id.
   * @param dto - Fields to change.
   */
  @Patch(':couponId')
  @ApiOperation({ summary: 'Update a course coupon' })
  @ApiOkResponse({ type: CouponView })
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('couponId', ParseUUIDPipe) couponId: string,
    @Body() dto: UpdateCouponDto,
  ) {
    return this.coupons.updateForOwner(actor, courseId, couponId, dto);
  }

  /**
   * Deletes a coupon.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param couponId - Coupon id.
   */
  @Delete(':couponId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete a course coupon' })
  @ApiOkResponse({ type: MessageResponseDto })
  async remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Param('couponId', ParseUUIDPipe) couponId: string,
  ): Promise<MessageDataDto> {
    await this.coupons.removeForOwner(actor, courseId, couponId);
    return { message: 'Coupon deleted.' };
  }

  /**
   * Previews a coupon against the course price for the authenticated buyer.
   *
   * @param actor - Authenticated buyer.
   * @param courseId - Course id.
   * @param dto - Code to validate.
   */
  @Post('validate')
  @HttpCode(200)
  @ApiOperation({ summary: 'Preview a coupon for a purchase' })
  @ApiOkResponse({ type: CouponValidationView })
  async validate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() dto: ValidateCouponDto,
  ) {
    return this.coupons.preview(actor, courseId, dto.code);
  }
}
