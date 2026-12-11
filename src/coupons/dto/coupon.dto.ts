import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/http/pagination.js';
import { COUPON_TYPES } from '../coupon.entity.js';
import type { CouponType } from '../coupon.entity.js';

/** Trims text before validation. */
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Uppercases the code so buyers can type it in any case. */
const normalizeCode = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Turns an empty date string into `null`. */
const nullableDate = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;

/** Parses a query boolean. */
const queryBoolean = ({ value }: { value: unknown }): unknown => {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
};

/** Fields accepted when creating a coupon. */
export class CreateCouponDto {
  @ApiProperty({
    minLength: 3,
    maxLength: 64,
    example: 'LAUNCH25',
    description: 'Uppercase code the buyer types.',
  })
  @Transform(normalizeCode)
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  code: string;

  @ApiProperty({
    minLength: 1,
    maxLength: 200,
    example: 'Launch week discount',
  })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @ApiProperty({
    enum: COUPON_TYPES,
    example: 'percent',
    description: '`percent` reads value as 1-100; `fixed` reads it as USD cents.',
  })
  @IsIn(COUPON_TYPES)
  type: CouponType;

  @ApiProperty({
    minimum: 1,
    example: 25,
    description: 'Percent (1-100) or USD cents for a fixed discount.',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  value: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2026-12-01T00:00:00.000Z',
  })
  @Transform(nullableDate)
  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2027-01-01T00:00:00.000Z',
  })
  @Transform(nullableDate)
  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: 1,
    example: 100,
    description: 'Total successful uses allowed; null means unlimited.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxRedemptions?: number | null;
}

/** Administrative creation additionally chooses the course. */
export class AdminCreateCouponDto extends CreateCouponDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Course the coupon applies to.',
  })
  @IsUUID('4')
  courseId: string;
}

/** Fields accepted when updating a coupon; `undefined` leaves a field alone. */
export class UpdateCouponDto {
  @ApiPropertyOptional({ minLength: 3, maxLength: 64, example: 'LAUNCH25' })
  @Transform(normalizeCode)
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  code?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 200 })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ enum: COUPON_TYPES })
  @IsOptional()
  @IsIn(COUPON_TYPES)
  type?: CouponType;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  value?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  @Transform(nullableDate)
  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @Transform(nullableDate)
  @IsOptional()
  @IsDateString()
  expiresAt?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxRedemptions?: number | null;
}

/** Query for the administrative coupon list. */
export class AdminListCouponsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Only coupons of this course.',
  })
  @IsOptional()
  @IsUUID('4')
  courseId?: string;

  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Partial match on code, title or course title.',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({
    description: 'Filter by the active flag.',
  })
  @Transform(queryBoolean)
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** Body of the coupon preview endpoint. */
export class ValidateCouponDto {
  @ApiProperty({ example: 'LAUNCH25' })
  @Transform(normalizeCode)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  code: string;
}

/** Body of the enrollment command; the coupon is optional. */
export class EnrollCourseDto {
  @ApiPropertyOptional({
    example: 'LAUNCH25',
    description: 'Coupon code to apply to this purchase.',
  })
  @Transform(normalizeCode)
  @IsOptional()
  @IsString()
  @MaxLength(64)
  couponCode?: string;
}
