import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiStandardErrors } from '../../common/http/api-standard-errors.decorator.js';
import type { CatalogTreeDataDto } from './dto/catalog-response.dto.js';
import { CatalogTreeResponseDto } from './dto/catalog-response.dto.js';
import { CatalogsService } from './catalogs.service.js';

/**
 * Public catalog browsing (`/catalogs`).
 *
 * This endpoint is intentionally unauthenticated: catalog discovery is part of
 * the public course experience. It returns the whole tree in one response and
 * is cached; mutations on the administrative surface invalidate the cache.
 */
@ApiTags('Catalogs')
@ApiStandardErrors()
@Controller('catalogs')
export class CatalogsController {
  constructor(private readonly catalogs: CatalogsService) {}

  /**
   * Returns the nested public catalog tree.
   *
   * @returns Root nodes with recursively nested children.
   */
  @Get()
  @ApiOperation({ summary: 'Browse the public catalog tree' })
  @ApiOkResponse({ type: CatalogTreeResponseDto })
  async tree(): Promise<CatalogTreeDataDto> {
    return { catalogs: await this.catalogs.tree() };
  }
}
