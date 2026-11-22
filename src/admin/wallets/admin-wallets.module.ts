import { Module } from '@nestjs/common';
import { IdentityModule } from '../../identity/identity.module.js';
import { WalletsModule } from '../../wallets/wallets.module.js';
import { AdminWalletsController } from './admin-wallets.controller.js';
import { AdminWalletsService } from './admin-wallets.service.js';
import { CanCreditWallets, CanReadWallets } from './wallets.guards.js';

/**
 * Admin wallet surface: read any wallet/journal and issue credits through
 * the settlement port. Capability guards authorize; the money movement
 * itself lives entirely in `WalletsModule`.
 */
@Module({
  imports: [IdentityModule, WalletsModule],
  controllers: [AdminWalletsController],
  providers: [AdminWalletsService, CanReadWallets, CanCreditWallets],
})
export class AdminWalletsModule {}
