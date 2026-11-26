import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/http/pagination.js';
import type { WalletTopup } from '../../../wallets/wallet-topup.entity.js';
import { WalletView } from '../../../wallets/wallet.view.js';

/** Trims the search term and drops a blank one. */
const normalizeSearch = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') {
    return value;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

/** Sort whitelist for `GET /admin/wallets`. */
export const ADMIN_WALLET_SORT_FIELDS = [
  'createdAt',
  'balance',
  'email',
] as const;

/** Query for listing funded wallets (newest credit-account first). */
export class ListAdminWalletsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description:
      'Case-insensitive partial match on the owner email, username or profile names.',
  })
  @Transform(normalizeSearch)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({
    enum: ADMIN_WALLET_SORT_FIELDS,
    default: 'createdAt',
  })
  @IsOptional()
  @IsIn(ADMIN_WALLET_SORT_FIELDS)
  sort?: (typeof ADMIN_WALLET_SORT_FIELDS)[number] = 'createdAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc' = 'desc';
}

/** One row of the admin wallet roster: balance plus its owner summary. */
export class AdminWalletRowView {
  @ApiProperty({ format: 'uuid' })
  walletId: string;

  @ApiProperty({ format: 'uuid' })
  userId: string;

  @ApiProperty({ example: 'learner@example.com' })
  email: string;

  @ApiProperty({ example: 'learner' })
  username: string;

  @ApiProperty({ nullable: true, example: 'Ada' })
  firstName: string | null;

  @ApiProperty({ nullable: true, example: 'Lovelace' })
  lastName: string | null;

  @ApiProperty({ example: 'USD' })
  currency: string;

  @ApiProperty({
    example: '12500',
    description: 'Available balance in USD cents (decimal string).',
  })
  balanceCents: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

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
