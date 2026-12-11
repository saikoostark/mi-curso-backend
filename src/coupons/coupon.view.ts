import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { Coupon, CouponType } from './coupon.entity.js';

/** Public representation of one coupon. */
export class CouponView {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid' })
  courseId: string;

  @ApiPropertyOptional({ type: String, example: 'Practical NestJS APIs' })
  courseTitle?: string;

  @ApiProperty({ example: 'LAUNCH25' })
  code: string;

  @ApiProperty({ example: 'Launch week discount' })
  title: string;

  @ApiProperty({ enum: ['percent', 'fixed'], example: 'percent' })
  type: CouponType;

  @ApiProperty({
    example: 25,
    description: 'Percent (1-100) or USD cents for a fixed discount.',
  })
  value: number;

  @ApiProperty({ example: true })
  active: boolean;

  @ApiProperty({ format: 'date-time', nullable: true })
  startsAt: string | null;

  @ApiProperty({ format: 'date-time', nullable: true })
  expiresAt: string | null;

  @ApiProperty({ type: Number, nullable: true, example: 100 })
  maxRedemptions: number | null;

  @ApiProperty({ example: 12 })
  redemptionCount: number;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;
}

/** Result of previewing a coupon against a course price. */
export class CouponValidationView {
  @ApiProperty({ format: 'uuid' })
  couponId: string;

  @ApiProperty({ example: 'LAUNCH25' })
  code: string;

  @ApiProperty({ example: 'Launch week discount' })
  title: string;

  @ApiProperty({ example: 5500, description: 'Course price in USD cents.' })
  priceCents: number;

  @ApiProperty({ example: 1375, description: 'Discount in USD cents.' })
  discountCents: number;

  @ApiProperty({ example: 4125, description: 'Amount the buyer pays.' })
  finalPriceCents: number;
}

/**
 * Maps a coupon entity to its API view.
 *
 * @param coupon - Coupon row.
 * @param courseTitle - Title when the read joined the course.
 */
export function toCouponView(
  coupon: Coupon,
  courseTitle?: string,
): CouponView {
  return {
    id: coupon.id,
    courseId: coupon.courseId,
    courseTitle,
    code: coupon.code,
    title: coupon.title,
    type: coupon.type,
    value: coupon.value,
    active: coupon.active,
    startsAt: coupon.startsAt ? new Date(coupon.startsAt).toISOString() : null,
    expiresAt: coupon.expiresAt
      ? new Date(coupon.expiresAt).toISOString()
      : null,
    maxRedemptions: coupon.maxRedemptions,
    redemptionCount: coupon.redemptionCount,
    createdAt: new Date(coupon.createdAt).toISOString(),
    updatedAt: new Date(coupon.updatedAt).toISOString(),
  };
}
