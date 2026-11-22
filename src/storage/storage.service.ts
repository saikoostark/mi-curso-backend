import type { Readable } from 'node:stream';

/** Result of inspecting one object without downloading it. */
export interface StoredObjectHead {
  exists: boolean;
  sizeBytes?: number;
  contentType?: string;
}

/** Options for minting a presigned PUT URL. */
export interface PresignPutOptions {
  contentType: string;
  /** Declared upload size, used for logging/policy only in this phase. */
  sizeBytes: number;
  /** Lifetime of the URL, in seconds. */
  expiresIn: number;
}

/** Options for writing an object (used by the transcode worker). */
export interface PutObjectOptions {
  contentType: string;
}

/** Thrown when an object is missing from storage. */
export class StorageObjectNotFoundError extends Error {
  constructor(readonly key: string) {
    super(`Storage object not found: ${key}`);
    this.name = 'StorageObjectNotFoundError';
  }
}

/**
 * Object-storage port.
 *
 * The application never receives media bytes: uploads are presigned URLs minted
 * here and performed by the client directly against the storage backend, and
 * the transcode worker reads/writes through `get`/`put`. A concrete adapter is
 * bound in `StorageModule`; callers only ever depend on this abstraction.
 */
export abstract class StorageService {
  /** Mints a presigned PUT URL the client uploads to directly. */
  abstract presignPut(key: string, options: PresignPutOptions): Promise<string>;

  /** Checks whether an object exists and returns its metadata. */
  abstract head(key: string): Promise<StoredObjectHead>;

  /** Streams an object out of storage. */
  abstract get(key: string): Promise<Readable>;

  /** Writes an object into storage (worker only). */
  abstract put(
    key: string,
    source: Readable | Buffer,
    options: PutObjectOptions,
  ): Promise<void>;

  /** Deletes an object (best-effort; missing keys are not an error). */
  abstract delete(key: string): Promise<void>;

  /** Builds the public URL for an object, used by m3u8 playlists/downloads. */
  abstract publicUrl(key: string): string;
}
