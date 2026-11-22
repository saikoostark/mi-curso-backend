import { ApiProperty } from '@nestjs/swagger';
import { PaginationMeta } from '../../common/http/pagination.js';
import { MediaAssetView } from '../media.view.js';

/** Payload returned when an upload is minted. */
export class UploadDataDto {
  @ApiProperty({
    format: 'uuid',
    example: '1f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  assetId: string;

  @ApiProperty({
    example: 'http://127.0.0.1:8333/app/raw/abc.mp4?X-Amz-...',
    description: 'Presigned PUT URL the client uploads to directly.',
  })
  uploadUrl: string;
}

/** Success envelope for a minted upload. */
export class UploadResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: UploadDataDto })
  data: UploadDataDto;
}

/** Success envelope for one media asset. */
export class MediaAssetResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: MediaAssetView })
  data: MediaAssetView;
}

/** Paged payload for the owner's media list. */
export class MediaAssetPageDataDto {
  @ApiProperty({ type: [MediaAssetView] })
  page: MediaAssetView[];

  @ApiProperty({ type: PaginationMeta })
  pagination: PaginationMeta;
}

/** Success envelope for a paged media list. */
export class MediaAssetPageResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: MediaAssetPageDataDto })
  data: MediaAssetPageDataDto;
}
