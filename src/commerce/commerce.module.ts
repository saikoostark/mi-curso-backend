import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Course } from '../courses/course.entity.js';
import { CouponsModule } from '../coupons/coupons.module.js';
import { Enrollment } from '../enrollments/enrollment.entity.js';
import { IdentityModule } from '../identity/identity.module.js';
import { LedgerAccount } from '../wallets/ledger-account.entity.js';
import { LedgerPosting } from '../wallets/ledger-posting.entity.js';
import { LedgerTransaction } from '../wallets/ledger-transaction.entity.js';
import { Wallet } from '../wallets/wallet.entity.js';
import { WalletsModule } from '../wallets/wallets.module.js';
import { AdminPurchasesController } from './admin-purchases.controller.js';
import { CommerceReadService } from './commerce-read.service.js';
import { CommerceController } from './commerce.controller.js';
import { CommerceService } from './commerce.service.js';
import { Purchase } from './purchase.entity.js';

/**
 * Commerce domain: purchases, refunds and the sole enrollment writer.
 *
 * Sits above courses, enrollments and wallets and depends on none of them
 * importing commerce back. Money legs go through `WalletMovementService`
 * (exported by wallets) so journal writes stay inside the wallet module.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Purchase,
      Enrollment,
      Course,
      Wallet,
      LedgerAccount,
      LedgerTransaction,
      LedgerPosting,
    ]),
    IdentityModule,
    WalletsModule,
    CouponsModule,
  ],
  controllers: [CommerceController, AdminPurchasesController],
  providers: [CommerceService, CommerceReadService],
  exports: [CommerceReadService],
})
export class CommerceModule {}
