import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/http/pagination.js';

/** Trims text fields before validation. */
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Paging for `GET /wallet/transactions`. */
export class ListWalletTransactionsQueryDto extends PaginationQueryDto {}

/** Body of `POST /admin/wallets/:userId/credits`. */
export class CreditWalletDto {
  @ApiProperty({
    example: '50000',
    description:
      'Credit amount in USD cents as a positive decimal string (max 12 digits).',
  })
  @Transform(trim)
  @IsString()
  @MaxLength(12)
  amountCents: string;

  @ApiProperty({
    minLength: 3,
    maxLength: 500,
    example: 'Support refund agreed by email',
    description: 'Reason stored on the top-up and the journal transaction.',
  })
  @Transform(trim)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
