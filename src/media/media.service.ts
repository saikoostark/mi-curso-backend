import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import { Repository } from 'typeorm';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import type { StoredObjectHead } from '../storage/storage.service.js';
import { StorageService } from '../storage/storage.service.js';
import {
  MEDIA_PUBLISHER,
  MEDIA_VIDEO_UPLOADED_EVENT,
} from './media.constants.js';
import type { MediaKind } from './media.entity.js';
import { MediaAsset } from './media.entity.js';
import { MEDIA_ERRORS } from './media.error-codes.js';
import type { MediaAssetView } from './media.view.js';
import { toMediaAssetView } from './media.view.js';

/** Fields accepted when minting a presigned upload. */
export interface CreateUploadInput {
  kind: MediaKind;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

/** Paging options for the owner's media list. */
export interface MediaListOptions {
  offset: number;
  limit: number;
  kind?: MediaKind;
}

/** One page of media views plus the total count. */
export interface MediaPage {
  items: MediaAssetView[];
  total: number;
}

/** Env key holding the per-kind byte cap. */
const KIND_LIMIT_KEY: Record<MediaKind, string> = {
  video: 'MEDIA_MAX_VIDEO_BYTES',
  image: 'MEDIA_MAX_IMAGE_BYTES',
  file: 'MEDIA_MAX_FILE_BYTES',
};

/** Fallback caps: 2 GiB video, 10 MiB image, 1 GiB file. */
const KIND_LIMIT_DEFAULT: Record<MediaKind, number> = {
  video: 2_147_483_648,
  image: 10_485_760,
  file: 1_073_741_824,
};

/** Default presigned URL lifetime (15 minutes). */
const DEFAULT_UPLOAD_URL_TTL_SECONDS = 900;

/**
 * Media write/read use cases.
 *
 * Uploads are two-step: `createUpload` mints a presigned PUT URL and records a
 * `pending` row; the client uploads directly to SeaweedFS; `completeUpload`
 * verifies the object and either marks the asset ready (image/file) or emits a
 * transcode event (video). The transcode worker owns later status/progress
 * transitions through its own repository.
 */
@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    @InjectRepository(MediaAsset)
    private readonly assets: Repository<MediaAsset>,
    private readonly storage: StorageService,
    private readonly config: ConfigService,
    @Inject(MEDIA_PUBLISHER) private readonly publisher: ClientProxy,
  ) {}

  /**
   * Mints a presigned upload URL for a new asset.
   *
   * @param actor - Authenticated caller (the asset owner).
   * @param input - Kind, filename, MIME type and declared size.
   * @returns The asset id and the presigned PUT URL.
   */
  async createUpload(
    actor: AuthenticatedUser,
    input: CreateUploadInput,
  ): Promise<{ assetId: string; uploadUrl: string }> {
    this.assertSupportedKind(input.kind, input.mimeType);
    this.assertSizeWithinLimit(input.kind, input.sizeBytes);

    const originalName = sanitizeOriginalName(input.filename);
    const id = randomUUID();
    const storageKey = `raw/${id}${safeExtension(originalName)}`;

    const uploadUrl = await this.presign(storageKey, input.mimeType);

    await this.assets.insert({
      id,
      ownerId: actor.id,
      kind: input.kind,
      status: 'pending',
      progress: 0,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      storageKey,
      originalName,
      publicUrl: null,
      playbackUrl: null,
      durationSeconds: null,
      errorMessage: null,
    });

    return { assetId: id, uploadUrl };
  }

  /**
   * Confirms the client finished uploading to the presigned URL.
   *
   * Idempotent: an asset already past `pending` is returned as-is. Verifies the
   * object exists and re-checks its size against the per-kind cap, then marks
   * image/file assets ready and emits a transcode event for videos.
   *
   * @param actor - Asset owner or superuser.
   * @param id - Asset id.
   * @returns The updated asset view.
   */
  async completeUpload(
    actor: AuthenticatedUser,
    id: string,
  ): Promise<MediaAssetView> {
    const asset = await this.findOneFor(actor, id);
    if (asset.status !== 'pending') {
      return toMediaAssetView(asset);
    }

    const head = await this.head(asset.storageKey);
    if (!head.exists) {
      throw new ConflictException({
        code: MEDIA_ERRORS.mediaNotUploaded,
        message: 'The upload has not reached storage yet.',
      });
    }

    asset.sizeBytes = head.sizeBytes ?? asset.sizeBytes;
    asset.mimeType = head.contentType ?? asset.mimeType;
    this.assertSizeWithinLimit(asset.kind, asset.sizeBytes);

    if (asset.kind === 'video') {
      asset.status = 'uploaded';
    } else {
      asset.status = 'ready';
      asset.progress = 100;
      asset.publicUrl = this.storage.publicUrl(asset.storageKey);
    }
    await this.assets.save(asset);

    if (asset.kind === 'video') {
      this.publisher.emit(MEDIA_VIDEO_UPLOADED_EVENT, { assetId: asset.id });
    }

    return toMediaAssetView(asset);
  }

  /**
   * Lists the caller's assets, newest first.
   *
   * @param actor - Authenticated caller.
   * @param options - Kind filter and paging.
   * @returns The page and total count.
   */
  async listOwn(
    actor: AuthenticatedUser,
    options: MediaListOptions,
  ): Promise<MediaPage> {
    const [rows, total] = await this.assets.findAndCount({
      where: {
        ownerId: actor.id,
        ...(options.kind ? { kind: options.kind } : {}),
      },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: options.offset,
      take: options.limit,
    });

    return { items: rows.map(toMediaAssetView), total };
  }

  /**
   * Reads one asset owned by (or visible to) the caller.
   *
   * @param actor - Asset owner or superuser.
   * @param id - Asset id.
   * @returns The asset view.
   */
  async detail(actor: AuthenticatedUser, id: string): Promise<MediaAssetView> {
    return toMediaAssetView(await this.findOneFor(actor, id));
  }

  /**
   * Deletes an asset: best-effort object removal, then the row.
   *
   * @param actor - Asset owner or superuser.
   * @param id - Asset id.
   */
  async remove(actor: AuthenticatedUser, id: string): Promise<void> {
    const asset = await this.findOneFor(actor, id);

    try {
      await this.storage.delete(asset.storageKey);
    } catch (error) {
      // The row is still removed below; a future sweep handles orphan objects.
      this.warn(asset.storageKey, error);
    }

    await this.assets.delete({ id: asset.id });
  }

  /**
   * Loads an asset, enforcing owner-or-superuser access.
   *
   * @param actor - Authenticated caller.
   * @param id - Asset id.
   * @returns The asset row.
   * @throws NotFoundException when the asset does not exist.
   * @throws ForbiddenException when the caller is neither owner nor superuser.
   */
  private async findOneFor(
    actor: AuthenticatedUser,
    id: string,
  ): Promise<MediaAsset> {
    const asset = await this.assets.findOne({ where: { id } });
    if (!asset) {
      throw new NotFoundException({
        code: MEDIA_ERRORS.mediaNotFound,
        message: 'Media asset not found.',
      });
    }

    if (actor.id !== asset.ownerId && !actor.isSuperuser) {
      throw new ForbiddenException({
        code: MEDIA_ERRORS.mediaForbidden,
        message: 'Only the asset owner can perform this action.',
      });
    }

    return asset;
  }

  /** Mints a presigned URL, mapping storage failures to the domain error. */
  private async presign(key: string, contentType: string): Promise<string> {
    try {
      return await this.storage.presignPut(key, {
        contentType,
        sizeBytes: 0,
        expiresIn: this.uploadUrlTtlSeconds,
      });
    } catch (error) {
      this.warn(key, error);
      throw new InternalServerErrorException({
        code: MEDIA_ERRORS.mediaUploadFailed,
        message: 'Could not prepare the upload. Please retry.',
      });
    }
  }

  /** Inspects an object, mapping storage failures to a retryable 500. */
  private async head(key: string): Promise<StoredObjectHead> {
    try {
      return await this.storage.head(key);
    } catch (error) {
      this.warn(key, error);
      throw new InternalServerErrorException({
        code: MEDIA_ERRORS.mediaUploadFailed,
        message: 'Could not verify the upload. Please retry.',
      });
    }
  }

  private assertSupportedKind(kind: MediaKind, mimeType: string): void {
    if (kind === 'file') {
      return;
    }
    if (!mimeType.startsWith(`${kind}/`)) {
      throw new UnsupportedMediaTypeException({
        code: MEDIA_ERRORS.unsupportedMediaType,
        message: `The MIME type does not match the ${kind} kind.`,
      });
    }
  }

  private assertSizeWithinLimit(kind: MediaKind, sizeBytes: number): void {
    const limit = this.limitFor(kind);
    if (sizeBytes > limit) {
      throw new PayloadTooLargeException({
        code: MEDIA_ERRORS.mediaTooLarge,
        message: 'The upload exceeds the allowed size for its kind.',
        kind,
        limit,
      });
    }
  }

  private limitFor(kind: MediaKind): number {
    const raw = this.config.get<string>(KIND_LIMIT_KEY[kind]);
    const parsed = raw === undefined ? Number.NaN : Number(raw);
    return Number.isFinite(parsed) && parsed > 0
      ? parsed
      : KIND_LIMIT_DEFAULT[kind];
  }

  private get uploadUrlTtlSeconds(): number {
    const raw = this.config.get<string>('MEDIA_UPLOAD_URL_TTL_SECONDS');
    const parsed = raw === undefined ? Number.NaN : Number(raw);
    return Number.isFinite(parsed) && parsed > 0
      ? parsed
      : DEFAULT_UPLOAD_URL_TTL_SECONDS;
  }

  /** Logs a storage failure without leaking credentials or object bytes. */
  private warn(key: string, error: unknown): void {
    const message = error instanceof Error ? error.message : 'storage failure';
    this.logger.warn(`storage operation failed for "${key}": ${message}`);
  }
}

/** Sanitizes a client filename for display/download headers only. */
function sanitizeOriginalName(value: string): string {
  const stripped = Array.from(basename(value))
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim();

  return (stripped || 'file').slice(0, 255);
}

/** Derives a safe lowercase extension from the sanitized name, or ''. */
function safeExtension(name: string): string {
  const ext = extname(name)
    .toLowerCase()
    .replace(/^\./, '')
    .replace(/[^a-z0-9]/g, '');
  return ext.length > 0 && ext.length <= 10 ? `.${ext}` : '';
}
