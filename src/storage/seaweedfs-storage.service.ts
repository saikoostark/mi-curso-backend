import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Readable } from 'node:stream';
import type {
  PresignPutOptions,
  PutObjectOptions,
  StoredObjectHead,
} from './storage.service.js';
import {
  StorageObjectNotFoundError,
  StorageService,
} from './storage.service.js';

/** Default presigned upload URL lifetime (15 minutes). */
const DEFAULT_UPLOAD_URL_TTL_SECONDS = 900;

/**
 * `StorageService` backed by a SeaweedFS S3 gateway.
 *
 * Keys are server-generated and carry a `raw/` (originals) or `hls/`
 * (transcoded output) prefix; public playback/download URLs are composed from
 * `SEAWEEDFS_PUBLIC_BASE_URL`. Only this adapter imports the AWS SDK.
 */
@Injectable()
export class SeaweedFsStorageService extends StorageService {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicBaseUrl: string;
  private readonly uploadUrlTtlSeconds: number;

  constructor(config: ConfigService) {
    super();
    this.bucket = config.getOrThrow<string>('SEAWEEDFS_BUCKET');
    this.publicBaseUrl = config
      .getOrThrow<string>('SEAWEEDFS_PUBLIC_BASE_URL')
      .replace(/\/+$/, '');
    this.uploadUrlTtlSeconds =
      Number(config.get<string>('MEDIA_UPLOAD_URL_TTL_SECONDS')) ||
      DEFAULT_UPLOAD_URL_TTL_SECONDS;

    this.client = new S3Client({
      endpoint: config.getOrThrow<string>('SEAWEEDFS_S3_ENDPOINT'),
      region: config.getOrThrow<string>('SEAWEEDFS_S3_REGION'),
      credentials: {
        accessKeyId: config.getOrThrow<string>('SEAWEEDFS_S3_ACCESS_KEY'),
        secretAccessKey: config.getOrThrow<string>('SEAWEEDFS_S3_SECRET_KEY'),
      },
      forcePathStyle: true,
      // SeaweedFS does not implement S3's newer checksum trailers: the SDK's
      // default CRC32 headers are misread as Content-MD5 and rejected with
      // `BadDigest` on presigned uploads.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  presignPut(key: string, options: PresignPutOptions): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: options.contentType,
      }),
      { expiresIn: this.uploadUrlTtlSeconds },
    );
  }

  async head(key: string): Promise<StoredObjectHead> {
    try {
      const result = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return {
        exists: true,
        sizeBytes: result.ContentLength,
        contentType: result.ContentType,
      };
    } catch (error) {
      if (isNotFound(error)) {
        return { exists: false };
      }
      throw error;
    }
  }

  async get(key: string): Promise<Readable> {
    try {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return result.Body as Readable;
    } catch (error) {
      if (isNotFound(error)) {
        throw new StorageObjectNotFoundError(key);
      }
      throw error;
    }
  }

  async put(
    key: string,
    source: Readable | Buffer,
    options: PutObjectOptions,
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: source,
        ContentType: options.contentType,
      }),
    );
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  publicUrl(key: string): string {
    return `${this.publicBaseUrl}/${key}`;
  }
}

/** True when an S3 call failed because the object/bucket does not exist. */
function isNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { $metadata?: { httpStatusCode?: number } }).$metadata
      ?.httpStatusCode === 404
  );
}
