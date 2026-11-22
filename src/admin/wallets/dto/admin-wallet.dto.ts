import { ApiProperty } from '@nestjs/swagger';
import type { WalletTopup } from '../../../wallets/wallet-topup.entity.js';
import { WalletView } from '../../../wallets/wallet.view.js';

/** Top-up projection returned by the admin credit route. */
export class TopupView {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: ['admin_manual', 'payment_provider'],
    description: 'Funding adapter that produced the top-up.',
  })
  source: string;

  @ApiProperty({
    enum: ['pending', 'credited', 'failed', 'canceled'],
    description: 'Top-up lifecycle state.',
  })
  status: string;

  @ApiProperty({ example: '50000', description: 'Amount in USD cents.' })
  amountCents: string;

  @ApiProperty({ example: 'USD' })
  currency: string;

  @ApiProperty({ format: 'uuid' })
  targetUserId: string;

  @ApiProperty()
  idempotencyKey: string;

  @ApiProperty({ nullable: true })
  externalReference: string | null;

  @ApiProperty({ nullable: true, format: 'uuid' })
  creditedTransactionId: string | null;

  @ApiProperty()
  createdAt: Date;
}

/** Maps a settlement entity to its API projection. */
export function toTopupView(topup: WalletTopup): TopupView {
  return {
    id: topup.id,
    source: topup.source,
    status: topup.status,
    amountCents: topup.amountCents,
    currency: topup.currency,
    targetUserId: topup.targetUserId,
    idempotencyKey: topup.idempotencyKey,
    externalReference: topup.externalReference,
    creditedTransactionId: topup.creditedTransactionId,
    createdAt: topup.createdAt,
  };
}

/** Success envelope for `POST /admin/wallets/:userId/credits`. */
export class CreditWalletResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({
    type: Object,
    description:
      'Settlement outcome: `{ topup, wallet, replayed }` with the post-credit wallet balance.',
  })
  data: { topup: TopupView; wallet: WalletView; replayed: boolean };
}
