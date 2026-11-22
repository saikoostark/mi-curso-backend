import { ApiProperty } from '@nestjs/swagger';

/**
 * Wallet projection returned to learners and admins.
 *
 * A user without a provisioned wallet row reads as a zero balance; reads
 * never create wallets.
 */
export class WalletView {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Wallet row id; null while the user has never held funds.',
  })
  walletId: string | null;

  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty({ example: 'USD' })
  currency: string;

  @ApiProperty({
    example: '1250',
    description: 'Available balance in USD cents (decimal string).',
  })
  balanceCents: string;
}

/** One journal event visible in the learner's wallet history. */
export class WalletTransactionView {
  @ApiProperty({ format: 'uuid', description: 'Ledger transaction id.' })
  id: string;

  @ApiProperty({
    enum: ['wallet_credit', 'course_purchase', 'course_refund'],
    description: 'Kind of monetary event.',
  })
  kind: string;

  @ApiProperty({
    example: '-4900',
    description:
      'Signed amount in USD cents from the wallet account perspective (positive credits, negative debits).',
  })
  amountCents: string;

  @ApiProperty({ example: 'USD' })
  currency: string;

  @ApiProperty({ example: 'Admin credit: promotion payout' })
  description: string;

  @ApiProperty()
  createdAt: Date;
}
