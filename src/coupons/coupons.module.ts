import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Course } from '../courses/course.entity.js';
import { CoursesModule } from '../courses/courses.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { Coupon } from './coupon.entity.js';
import { CouponRedemption } from './coupon-redemption.entity.js';
import { CouponsController } from './coupons.controller.js';
import { CouponsService } from './coupons.service.js';

/**
 * Course coupons.
 *
 * Owners manage their own coupons through the course routes; commerce resolves
 * and records redemptions inside its purchase transaction. The module exports
 * the service so checkout can reuse the validation and locking rules.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Coupon, CouponRedemption, Course]),
    IdentityModule,
    CoursesModule,
  ],
  controllers: [CouponsController],
  providers: [CouponsService],
  exports: [CouponsService],
})
export class CouponsModule {}
