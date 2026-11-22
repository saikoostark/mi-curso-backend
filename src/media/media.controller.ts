import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { paginated } from '../common/http/api-response.js';
import { ApiStandardErrors } from '../common/http/api-standard-errors.decorator.js';
import type { MessageDataDto } from '../common/http/message-response.dto.js';
import { MessageResponseDto } from '../common/http/message-response.dto.js';
import { buildPaginationMeta } from '../common/http/pagination.js';
import { CurrentUser } from '../identity/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../identity/guards/jwt-auth.guard.js';
import { CreateUploadDto, MediaListQueryDto } from './dto/media.dto.js';
import {
  MediaAssetPageResponseDto,
  MediaAssetResponseDto,
  UploadResponseDto,
} from './dto/media-response.dto.js';
import { MediaService } from './media.service.js';

/**
 * Media asset management (`/media`).
 *
 * The backend never receives media bytes: `POST /media/uploads` mints a
 * presigned PUT URL, the client uploads directly to SeaweedFS, then
 * `POST /media/uploads/:id/complete` verifies and records the asset. Videos are
 * queued for transcoding; images/files become immediately downloadable.
 */
@ApiTags('Media')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@UseGuards(JwtAuthGuard)
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  /**
   * Mints a presigned upload URL.
   *
   * @param actor - Authenticated caller (becomes the asset owner).
   * @param dto - Kind, filename, MIME type and declared size.
   */
  @Post('uploads')
  @ApiOperation({ summary: 'Create a media upload (presigned URL)' })
  @ApiCreatedResponse({ type: UploadResponseDto })
  async createUpload(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateUploadDto,
  ) {
    return this.media.createUpload(actor, dto);
  }

  /**
   * Confirms a completed upload.
   *
   * @param actor - Asset owner or superuser.
   * @param id - Asset id.
   */
  @Post('uploads/:id/complete')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Confirm an upload completed',
    description:
      'Verifies the object in storage; images/files become ready, videos are queued for transcoding.',
  })
  @ApiOkResponse({ type: MediaAssetResponseDto })
  async completeUpload(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.completeUpload(actor, id);
  }

  /**
   * Lists the caller's assets.
   *
   * @param actor - Authenticated caller.
   * @param query - Kind filter and paging.
   */
  @Get()
  @ApiOperation({ summary: 'List my media assets' })
  @ApiOkResponse({ type: MediaAssetPageResponseDto })
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: MediaListQueryDto,
  ) {
    const { items, total } = await this.media.listOwn(actor, {
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
      kind: query.kind,
    });

    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * Reads one asset (status/progress polling endpoint).
   *
   * @param actor - Asset owner or superuser.
   * @param id - Asset id.
   */
  @Get(':id')
  @ApiOperation({ summary: 'Read a media asset' })
  @ApiOkResponse({ type: MediaAssetResponseDto })
  async detail(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.media.detail(actor, id);
  }

  /**
   * Deletes one asset.
   *
   * @param actor - Asset owner or superuser.
   * @param id - Asset id.
   */
  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete a media asset' })
  @ApiOkResponse({ type: MessageResponseDto })
  async remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MessageDataDto> {
    await this.media.remove(actor, id);
    return { message: 'Media asset deleted.' };
  }
}
