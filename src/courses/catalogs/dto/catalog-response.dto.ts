import { ApiProperty } from '@nestjs/swagger';
import { CatalogTreeNode, CatalogView } from '../catalog.view.js';

/** Data payload of the public catalog tree. */
export class CatalogTreeDataDto {
  @ApiProperty({
    type: [CatalogTreeNode],
    description: 'Root catalogs with recursively nested children.',
  })
  catalogs: CatalogTreeNode[];
}

/** Success envelope for `GET /catalogs`. */
export class CatalogTreeResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: CatalogTreeDataDto })
  data: CatalogTreeDataDto;
}

/** Data payload of the flat admin catalog list. */
export class CatalogListDataDto {
  @ApiProperty({
    type: [CatalogView],
    description: 'Every catalog in name order.',
  })
  catalogs: CatalogView[];
}

/** Success envelope for the admin catalog list. */
export class CatalogListResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: CatalogListDataDto })
  data: CatalogListDataDto;
}

/** Success envelope for one catalog. */
export class CatalogResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: CatalogView })
  data: CatalogView;
}
