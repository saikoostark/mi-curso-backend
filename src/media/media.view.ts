import { ApiProperty } from '@nestjs/swagger';
import type { MediaKind, MediaStatus } from './media.entity.js';
import type { MediaAsset } from './media.entity.js';

/** Public representation of a media asset. */
export class MediaAssetView {
  @ApiProperty({
    format: 'uuid',
    example: '1f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({ enum: ['video', 'image', 'file'], example: 'video' })
  kind: MediaKind;

  @ApiProperty({
    enum: ['pending', 'uploaded', 'processing', 'ready', 'failed'],
    example: 'ready',
  })
  status: MediaStatus;

  @ApiProperty({ example: 100, description: 'Transcode progress, 0-100.' })
  progress: number;

  @ApiProperty({ example: 'video/mp4' })
  mimeType: string;

  @ApiProperty({ example: 123456789, description: 'Object size in bytes.' })
  sizeBytes: number;

  @ApiProperty({ example: 'lecture1.mp4' })
  originalName: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'http://127.0.0.1:8888/buckets/app/raw/abc.mp4',
  })
  publicUrl: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'http://127.0.0.1:8888/buckets/app/hls/abc/master.m3u8',
  })
  playbackUrl: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 420,
    description: 'Video duration in seconds; null until transcoded.',
  })
  durationSeconds: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: 'Failure reason when status is `failed`.',
  })
  errorMessage: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  updatedAt: string;
}

/**
 * Maps a persisted asset to its public view.
 *
 * The internal `storageKey` and `ownerId` are never exposed.
 *
 * @param asset - Persisted media asset.
 * @returns The media asset view.
 */
export function toMediaAssetView(asset: MediaAsset): MediaAssetView {
  return {
    id: asset.id,
    kind: asset.kind,
    status: asset.status,
    progress: asset.progress,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    originalName: asset.originalName,
    publicUrl: asset.publicUrl,
    playbackUrl: asset.playbackUrl,
    durationSeconds: asset.durationSeconds,
    errorMessage: asset.errorMessage,
    createdAt: asset.createdAt.toISOString(),
    updatedAt: asset.updatedAt.toISOString(),
  };
}
