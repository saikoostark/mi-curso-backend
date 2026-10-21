import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiStandardErrors } from '../../common/http/api-standard-errors.decorator.js';
import type { MessageDataDto } from '../../common/http/message-response.dto.js';
import { MessageResponseDto } from '../../common/http/message-response.dto.js';
import { JwtAuthGuard } from '../../identity/guards/jwt-auth.guard.js';
import {
  CatalogListResponseDto,
  CatalogResponseDto,
} from '../../courses/catalogs/dto/catalog-response.dto.js';
import {
  CreateCatalogDto,
  UpdateCatalogDto,
} from '../../courses/catalogs/dto/catalog.dto.js';
import { AdminCatalogsService } from './admin-catalogs.service.js';
import {
  CanCreateCatalogs,
  CanDeleteCatalogs,
  CanReadCatalogs,
  CanUpdateCatalogs,
} from './catalogs.guards.js';

/**
 * Administrative catalog management (`/admin/catalogs`).
 *
 * The public tree lives at `/catalogs`; these routes are the write surface and
 * the flat management listing. Every route requires its concrete catalog
 * capability, and superusers bypass the check through `AttributeGuard`.
 */
@ApiTags('Admin catalogs')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@UseGuards(JwtAuthGuard)
@Controller('admin/catalogs')
export class AdminCatalogsController {
  constructor(private readonly catalogs: AdminCatalogsService) {}

  /**
   * Lists every catalog in flat form.
   *
   * @returns Flat catalog views.
   */
  @Get()
  @UseGuards(CanReadCatalogs)
  @ApiOperation({ summary: 'List catalogs for management' })
  @ApiOkResponse({ type: CatalogListResponseDto })
  async list() {
    return { catalogs: await this.catalogs.list() };
  }

  /**
   * Reads one catalog.
   *
   * @param id - Catalog id.
   */
  @Get(':id')
  @UseGuards(CanReadCatalogs)
  @ApiOperation({ summary: 'Read one catalog' })
  @ApiOkResponse({ type: CatalogResponseDto })
  async detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalogs.detail(id);
  }

  /**
   * Creates a catalog node.
   *
   * @param dto - Catalog fields.
   */
  @Post()
  @UseGuards(CanCreateCatalogs)
  @ApiOperation({ summary: 'Create a catalog' })
  @ApiCreatedResponse({ type: CatalogResponseDto })
  async create(@Body() dto: CreateCatalogDto) {
    return this.catalogs.create(dto);
  }

  /**
   * Updates or moves a catalog node.
   *
   * @param id - Catalog id.
   * @param dto - Fields to change.
   */
  @Patch(':id')
  @UseGuards(CanUpdateCatalogs)
  @ApiOperation({ summary: 'Update or move a catalog' })
  @ApiOkResponse({ type: CatalogResponseDto })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCatalogDto,
  ) {
    return this.catalogs.update(id, dto);
  }

  /**
   * Deletes an empty, unused catalog node.
   *
   * @param id - Catalog id.
   */
  @Delete(':id')
  @HttpCode(200)
  @UseGuards(CanDeleteCatalogs)
  @ApiOperation({ summary: 'Delete an empty catalog' })
  @ApiOkResponse({ type: MessageResponseDto })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MessageDataDto> {
    await this.catalogs.remove(id);
    return { message: 'Catalog deleted.' };
  }
}
