import { ApiProperty } from '@nestjs/swagger';
import { PaginationMeta } from '../../../common/http/pagination.js';
import { CreatorRequestView } from '../../../identity/creator-requests/creator-request.view.js';

/** Paged list payload for the admin creator-request queue. */
export class CreatorRequestListDataDto {
  @ApiProperty({
    type: [CreatorRequestView],
    description: 'Creator requests on the current page.',
  })
  page: CreatorRequestView[];

  @ApiProperty({
    type: () => PaginationMeta,
    description: 'Pagination metadata for the page.',
  })
  pagination: PaginationMeta;
}

/** Success envelope for a paged creator-request list. */
export class CreatorRequestListResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: CreatorRequestListDataDto })
  data: CreatorRequestListDataDto;
}
