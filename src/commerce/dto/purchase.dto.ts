import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { PaginationQueryDto } from '../../common/http/pagination.js';
import type { WalletView } from '../../wallets/wallet.view.js';
import { PurchaseView } from '../purchase.view.js';
import type { PurchaseStatus } from '../purchase.entity.js';

/** Trims text fields before validation. */
const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Body of `POST /admin/purchases/:id/refund`. */
export class RefundPurchaseDto {
  @ApiPropertyOptional({
    minLength: 3,
    maxLength: 500,
    example: 'Learner reported a broken lesson set',
    description: 'Reason stored on the purchase and the refund journal row.',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

/** Query for the administrative purchase list. */
export class ListAdminPurchasesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ['completed', 'refunded'] })
  @IsOptional()
  @IsIn(['completed', 'refunded'])
  status?: PurchaseStatus;

  @ApiPropertyOptional({
    description: 'Partial match on course title, buyer email or username.',
  })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ enum: ['createdAt', 'amount'], default: 'createdAt' })
  @IsOptional()
  @IsIn(['createdAt', 'amount'])
  sort?: 'createdAt' | 'amount';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';
}

/** Query for `GET /purchases/mine`. */
export class ListMyPurchasesQueryDto extends PaginationQueryDto {}

/** Success envelope for the enrollment (purchase) and refund commands. */
export class PurchaseResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({
    type: Object,
    description:
      'Command outcome: `{ purchase, wallet, replayed }` with the post-movement wallet balance.',
  })
  data: { purchase: PurchaseView; wallet: WalletView; replayed: boolean };
}
