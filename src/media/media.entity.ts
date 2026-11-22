import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from '../identity/users/user.entity.js';

/** Media asset kinds. Video and image are MIME-constrained; file is anything. */
export const MEDIA_KINDS = ['video', 'image', 'file'] as const;

/** Media asset kind. */
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** Lifecycle of a media asset. Videos flow through transcode; others skip it. */
export const MEDIA_STATUSES = [
  'pending',
  'uploaded',
  'processing',
  'ready',
  'failed',
] as const;

/** Media asset status. */
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

/**
 * A media object stored in SeaweedFS.
 *
 * The backend never touches media bytes: `createUpload` mints a presigned PUT
 * URL and the client uploads directly to storage; `complete` verifies the
 * object and, for videos, publishes a transcode event. `status`/`progress`
 * drive the realtime staging UI, and `publicUrl`/`playbackUrl` are the public
 * SeaweedFS links used for downloads and the HLS playlist.
 */
@Entity('media_assets')
@Index('idx_media_assets_owner_created_at_id', ['ownerId', 'createdAt', 'id'])
@Index('UQ_media_assets_storage_key', ['storageKey'], { unique: true })
@Check('CHK_media_assets_kind', `"kind" IN ('video', 'image', 'file')`)
@Check(
  'CHK_media_assets_status',
  `"status" IN ('pending', 'uploaded', 'processing', 'ready', 'failed')`,
)
@Check('CHK_media_assets_progress', '"progress" >= 0 AND "progress" <= 100')
@Check('CHK_media_assets_size_nonnegative', '"sizeBytes" >= 0')
@Check(
  'CHK_media_assets_duration_nonnegative',
  '"durationSeconds" IS NULL OR "durationSeconds" >= 0',
)
export class MediaAsset {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_media_assets',
  })
  id: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'ownerId',
    foreignKeyConstraintName: 'FK_media_assets_owner',
  })
  owner: Relation<User>;

  @Column({ type: 'uuid' })
  ownerId: string;

  @Column({ type: 'varchar', length: 16 })
  kind: MediaKind;

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status: MediaStatus;

  /** Transcode progress 0-100; always 100 when `ready`. */
  @Column({ type: 'int', default: 0 })
  progress: number;

  @Column({ type: 'varchar', length: 255 })
  mimeType: string;

  /**
   * Object size in bytes. Postgres returns `bigint` as a string, so the value
   * is converted back to a number on read (media caps are far below 2^53).
   */
  @Column({
    type: 'bigint',
    transformer: {
      to: (value: number) => value,
      from: (value: string | null) => (value === null ? 0 : Number(value)),
    },
  })
  sizeBytes: number;

  /** Server-generated opaque key (`raw/<uuid>.<ext>`), never client input. */
  @Column({ type: 'varchar', length: 255 })
  storageKey: string;

  /** Sanitized original filename, for display/download headers only. */
  @Column({ type: 'varchar', length: 255 })
  originalName: string;

  /** Public download URL; set for image/file on complete. */
  @Column({ type: 'varchar', length: 2048, nullable: true })
  publicUrl: string | null;

  /** Public HLS master playlist; set for video once transcoded. */
  @Column({ type: 'varchar', length: 2048, nullable: true })
  playbackUrl: string | null;

  @Column({ type: 'int', nullable: true })
  durationSeconds: number | null;

  @Column({ type: 'text', nullable: true })
  errorMessage: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
