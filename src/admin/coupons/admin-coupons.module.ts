import { Module } from '@nestjs/common';
import { CouponsModule } from '../../coupons/coupons.module.js';
import { IdentityModule } from '../../identity/identity.module.js';
import { AdminCouponsController } from './admin-coupons.controller.js';
import {
  CanCreateCoupons,
  CanDeleteCoupons,
  CanReadCoupons,
  CanUpdateCoupons,
} from './coupons.guards.js';

/** Administrative coupon routes and their capability guards. */
@Module({
  imports: [IdentityModule, CouponsModule],
  controllers: [AdminCouponsController],
  providers: [
    CanCreateCoupons,
    CanReadCoupons,
    CanUpdateCoupons,
    CanDeleteCoupons,
  ],
})
export class AdminCouponsModule {}
