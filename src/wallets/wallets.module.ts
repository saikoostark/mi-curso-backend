import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityModule } from '../identity/identity.module.js';
import { LedgerAccount } from './ledger-account.entity.js';
import { LedgerPosting } from './ledger-posting.entity.js';
import { LedgerTransaction } from './ledger-transaction.entity.js';
import { Wallet } from './wallet.entity.js';
import { WalletTopup } from './wallet-topup.entity.js';
import { WalletSettlementService } from './wallet-settlement.service.js';
import { WalletMovementService } from './wallet-movement.service.js';
import { WalletsController } from './wallets.controller.js';
import { WalletsReadService } from './wallets-read.service.js';

/**
 * Wallet core: balances, the append-only double-entry journal and the single
 * settlement port (`WalletSettlementService`) through which all funds enter.
 *
 * Commerce phases build purchases on top of these tables; nothing outside
 * this module writes journal postings directly.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Wallet,
      LedgerAccount,
      LedgerTransaction,
      LedgerPosting,
      WalletTopup,
    ]),
    IdentityModule,
  ],
  controllers: [WalletsController],
  providers: [WalletsReadService, WalletSettlementService, WalletMovementService],
  exports: [WalletsReadService, WalletSettlementService, WalletMovementService],
})
export class WalletsModule {}
