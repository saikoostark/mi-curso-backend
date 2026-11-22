import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { ClientProxy } from '@nestjs/microservices';
import type { Repository } from 'typeorm';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import type { StorageService } from '../storage/storage.service.js';
import type { MediaAsset } from './media.entity.js';
import { MEDIA_ERRORS } from './media.error-codes.js';
import { MEDIA_VIDEO_UPLOADED_EVENT } from './media.constants.js';
import { MediaService } from './media.service.js';

const OWNER: AuthenticatedUser = {
  id: 'owner-id',
  isSuperuser: false,
  isContentCreator: true,
  jti: 'jti',
  accessExpiresAtMs: Date.now() + 60_000,
};

const CONFIG: Record<string, string> = {
  MEDIA_MAX_VIDEO_BYTES: '1000',
  MEDIA_MAX_IMAGE_BYTES: '500',
  MEDIA_MAX_FILE_BYTES: '10000',
  MEDIA_UPLOAD_URL_TTL_SECONDS: '60',
};

/** Builds a full-ish asset row for service tests. */
function asset(partial: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: 'asset-id',
    ownerId: OWNER.id,
    kind: 'video',
    status: 'pending',
    progress: 0,
    mimeType: 'video/mp4',
    sizeBytes: 100,
    storageKey: 'raw/asset-id.mp4',
    originalName: 'lecture.mp4',
    publicUrl: null,
    playbackUrl: null,
    durationSeconds: null,
    errorMessage: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...partial,
  } as MediaAsset;
}

interface Harness {
  service: MediaService;
  findOne: ReturnType<typeof vi.fn>;
  findAndCount: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  deleteRow: ReturnType<typeof vi.fn>;
  presignPut: ReturnType<typeof vi.fn>;
  head: ReturnType<typeof vi.fn>;
  deleteObject: ReturnType<typeof vi.fn>;
  publicUrl: ReturnType<typeof vi.fn>;
  emit: ReturnType<typeof vi.fn>;
}

/** Builds the service with mocked collaborators. */
function buildService(
  overrides: { config?: Record<string, string> } = {},
): Harness {
  const findOne = vi.fn();
  const findAndCount = vi.fn();
  const insert = vi.fn();
  const save = vi.fn();
  const deleteRow = vi.fn();
  const presignPut = vi.fn().mockResolvedValue('https://presigned/url');
  const head = vi.fn();
  const deleteObject = vi.fn().mockResolvedValue(undefined);
  const publicUrl = vi.fn((key: string) => `http://pub/${key}`);
  const emit = vi.fn();

  const assets = {
    findOne,
    findAndCount,
    insert,
    save,
    delete: deleteRow,
  } as unknown as Repository<MediaAsset>;

  const storage = {
    presignPut,
    head,
    delete: deleteObject,
    publicUrl,
  } as unknown as StorageService;

  const config = {
    get: (key: string) => overrides.config?.[key] ?? CONFIG[key],
    getOrThrow: (key: string) => overrides.config?.[key] ?? CONFIG[key],
  } as unknown as ConfigService;

  const publisher = { emit } as unknown as ClientProxy;

  const service = new MediaService(assets, storage, config, publisher);
  return {
    service,
    findOne,
    findAndCount,
    insert,
    save,
    deleteRow,
    presignPut,
    head,
    deleteObject,
    publicUrl,
    emit,
  };
}

describe('MediaService', () => {
  it('mints a presigned upload and records a pending asset', async () => {
    const { service, insert, presignPut } = buildService();

    const result = await service.createUpload(OWNER, {
      kind: 'video',
      filename: 'Lecture One.MP4',
      mimeType: 'video/mp4',
      sizeBytes: 100,
    });

    expect(result.uploadUrl).toBe('https://presigned/url');
    expect(result.assetId).toEqual(expect.any(String));
    expect(presignPut).toHaveBeenCalledWith(expect.stringMatching(/^raw\//), {
      contentType: 'video/mp4',
      sizeBytes: 0,
      expiresIn: 60,
    });
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: result.assetId,
        ownerId: OWNER.id,
        kind: 'video',
        status: 'pending',
        mimeType: 'video/mp4',
      }),
    );
  });

  it('sanitizes the original filename and keeps the key server-generated', async () => {
    const { service, insert } = buildService();

    await service.createUpload(OWNER, {
      kind: 'file',
      filename: '../../etc/passwd.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 10,
    });

    const inserted = insert.mock.calls[0][0] as MediaAsset;
    expect(inserted.originalName).toBe('passwd.pdf');
    expect(inserted.storageKey).toMatch(/^raw\/[0-9a-f-]+\.pdf$/);
  });

  it('rejects a kind/mime mismatch', async () => {
    const { service } = buildService();

    await expect(
      service.createUpload(OWNER, {
        kind: 'image',
        filename: 'x.png',
        mimeType: 'video/mp4',
        sizeBytes: 10,
      }),
    ).rejects.toMatchObject({
      response: { code: MEDIA_ERRORS.unsupportedMediaType },
    });
  });

  it('rejects uploads over the per-kind cap', async () => {
    const { service } = buildService();

    await expect(
      service.createUpload(OWNER, {
        kind: 'video',
        filename: 'x.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 5000,
      }),
    ).rejects.toMatchObject({
      response: { code: MEDIA_ERRORS.mediaTooLarge },
    });
  });

  it('marks a confirmed image ready with a public URL', async () => {
    const { service, findOne, head, emit } = buildService();
    findOne.mockResolvedValue(asset({ kind: 'image', mimeType: 'image/png' }));
    head.mockResolvedValue({
      exists: true,
      sizeBytes: 100,
      contentType: 'image/png',
    });

    const view = await service.completeUpload(OWNER, 'asset-id');

    expect(view).toMatchObject({
      status: 'ready',
      progress: 100,
      publicUrl: 'http://pub/raw/asset-id.mp4',
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it('queues a confirmed video for transcoding', async () => {
    const { service, findOne, head, emit } = buildService();
    findOne.mockResolvedValue(asset({ kind: 'video' }));
    head.mockResolvedValue({
      exists: true,
      sizeBytes: 100,
      contentType: 'video/mp4',
    });

    const view = await service.completeUpload(OWNER, 'asset-id');

    expect(view.status).toBe('uploaded');
    expect(emit).toHaveBeenCalledWith(MEDIA_VIDEO_UPLOADED_EVENT, {
      assetId: 'asset-id',
    });
  });

  it('rejects completing before the object reached storage', async () => {
    const { service, findOne, head } = buildService();
    findOne.mockResolvedValue(asset({ kind: 'video' }));
    head.mockResolvedValue({ exists: false });

    await expect(
      service.completeUpload(OWNER, 'asset-id'),
    ).rejects.toMatchObject({
      response: { code: MEDIA_ERRORS.mediaNotUploaded },
    });
  });

  it('is idempotent once past pending', async () => {
    const { service, findOne, head, emit } = buildService();
    findOne.mockResolvedValue(asset({ kind: 'video', status: 'ready' }));

    const view = await service.completeUpload(OWNER, 'asset-id');

    expect(view.status).toBe('ready');
    expect(head).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('scopes the list to the caller and applies paging', async () => {
    const { service, findAndCount } = buildService();
    findAndCount.mockResolvedValue([[asset({ id: 'a' })], 1]);

    const page = await service.listOwn(OWNER, { offset: 10, limit: 5 });

    expect(page.total).toBe(1);
    expect(findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 5 }),
    );
  });

  it('enforces ownership on detail and remove', async () => {
    const { service, findOne, deleteObject } = buildService();
    findOne.mockResolvedValue(asset({ ownerId: 'someone-else' }));

    await expect(service.detail(OWNER, 'asset-id')).rejects.toMatchObject({
      response: { code: MEDIA_ERRORS.mediaForbidden },
    });
    await expect(service.remove(OWNER, 'asset-id')).rejects.toMatchObject({
      response: { code: MEDIA_ERRORS.mediaForbidden },
    });
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it('reports unknown assets as not found', async () => {
    const { service, findOne } = buildService();
    findOne.mockResolvedValue(null);

    await expect(service.detail(OWNER, 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('deletes the object and the row for the owner', async () => {
    const { service, findOne, deleteObject, deleteRow } = buildService();
    findOne.mockResolvedValue(asset());

    await service.remove(OWNER, 'asset-id');

    expect(deleteObject).toHaveBeenCalledWith('raw/asset-id.mp4');
    expect(deleteRow).toHaveBeenCalledWith({ id: 'asset-id' });
  });

  it('lets a superuser manage another user asset', async () => {
    const { service, findOne } = buildService();
    findOne.mockResolvedValue(asset({ ownerId: 'someone-else' }));

    await expect(
      service.detail({ ...OWNER, isSuperuser: true }, 'asset-id'),
    ).resolves.toMatchObject({ id: 'asset-id' });
  });
});
