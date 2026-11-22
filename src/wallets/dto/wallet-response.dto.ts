import { ApiProperty } from '@nestjs/swagger';
import { PaginationMeta } from '../../common/http/pagination.js';
import { WalletTransactionView, WalletView } from '../wallet.view.js';

/** Success envelope for `GET /wallet`. */
export class WalletResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: WalletView })
  data: WalletView;
}

/** Paged wallet journal payload. */
export class WalletTransactionListDataDto {
  @ApiProperty({
    type: [WalletTransactionView],
    description: 'Journal events on this page, newest first.',
  })
  page: WalletTransactionView[];

  @ApiProperty({ type: PaginationMeta })
  pagination: PaginationMeta;
}

/** Success envelope for `GET /wallet/transactions`. */
export class WalletTransactionListResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: WalletTransactionListDataDto })
  data: WalletTransactionListDataDto;
}
