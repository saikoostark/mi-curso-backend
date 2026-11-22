import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { ConfigService } from '@nestjs/config';
import { Readable } from 'node:stream';
import { SeaweedFsStorageService } from './seaweedfs-storage.service.js';
import { StorageObjectNotFoundError } from './storage.service.js';

/** Shared fake S3 client `send` method, swapped per test. */
const { send } = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock('@aws-sdk/client-s3', () => {
  class Command {
    constructor(public input: Record<string, unknown>) {}
  }

  return {
    S3Client: class {
      send = send;
    },
    HeadObjectCommand: Command,
    GetObjectCommand: Command,
    PutObjectCommand: Command,
    DeleteObjectCommand: Command,
  };
});

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn(),
}));

const CONFIG: Record<string, string> = {
  SEAWEEDFS_S3_ENDPOINT: 'http://127.0.0.1:8333',
  SEAWEEDFS_S3_REGION: 'us-east-1',
  SEAWEEDFS_S3_ACCESS_KEY: 'key',
  SEAWEEDFS_S3_SECRET_KEY: 'secret',
  SEAWEEDFS_BUCKET: 'app',
  SEAWEEDFS_PUBLIC_BASE_URL: 'http://127.0.0.1:8888/buckets/app/',
  MEDIA_UPLOAD_URL_TTL_SECONDS: '60',
};

/** Builds the adapter with the shared config, optionally overriding keys. */
function makeService(
  overrides: Record<string, string> = {},
): SeaweedFsStorageService {
  return new SeaweedFsStorageService({
    getOrThrow: (key: string) => overrides[key] ?? CONFIG[key],
    get: (key: string) => overrides[key] ?? CONFIG[key],
  } as unknown as ConfigService);
}

describe('SeaweedFsStorageService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('mints presigned PUT urls with the configured TTL', async () => {
    const service = makeService();
    vi.mocked(getSignedUrl).mockResolvedValue('https://presigned/url');

    const url = await service.presignPut('raw/abc.mp4', {
      contentType: 'video/mp4',
      sizeBytes: 42,
      expiresIn: 60,
    });

    expect(url).toBe('https://presigned/url');
    expect(getSignedUrl).toHaveBeenCalledTimes(1);
    const command = vi.mocked(getSignedUrl).mock.calls[0][1] as {
      input: Record<string, unknown>;
    };
    expect(command.input).toEqual({
      Bucket: 'app',
      Key: 'raw/abc.mp4',
      ContentType: 'video/mp4',
    });
    expect(vi.mocked(getSignedUrl).mock.calls[0][2]).toEqual({ expiresIn: 60 });
  });

  it('reports object metadata from a successful head', async () => {
    send.mockResolvedValue({ ContentLength: 42, ContentType: 'video/mp4' });

    await expect(makeService().head('raw/abc.mp4')).resolves.toEqual({
      exists: true,
      sizeBytes: 42,
      contentType: 'video/mp4',
    });
  });

  it('treats a 404 head as a missing object', async () => {
    send.mockRejectedValue({ $metadata: { httpStatusCode: 404 } });

    await expect(makeService().head('raw/missing')).resolves.toEqual({
      exists: false,
    });
  });

  it('returns the object body stream from get', async () => {
    const body = Readable.from('hello');
    send.mockResolvedValue({ Body: body });

    await expect(makeService().get('raw/abc.mp4')).resolves.toBe(body);
  });

  it('maps a 404 get to the domain not-found error', async () => {
    send.mockRejectedValue({ $metadata: { httpStatusCode: 404 } });

    await expect(makeService().get('raw/missing')).rejects.toBeInstanceOf(
      StorageObjectNotFoundError,
    );
  });

  it('uploads objects through put', async () => {
    send.mockResolvedValue({});

    await makeService().put('hls/abc/master.m3u8', Buffer.from('x'), {
      contentType: 'application/vnd.apple.mpegurl',
    });

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0][0] as { input: Record<string, unknown> };
    expect(command.input).toEqual({
      Bucket: 'app',
      Key: 'hls/abc/master.m3u8',
      Body: expect.any(Buffer),
      ContentType: 'application/vnd.apple.mpegurl',
    });
  });

  it('deletes objects', async () => {
    send.mockResolvedValue({});

    await makeService().delete('raw/abc.mp4');

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0][0] as { input: Record<string, unknown> };
    expect(command.input).toEqual({ Bucket: 'app', Key: 'raw/abc.mp4' });
  });

  it('composes public urls from the configured base, without a double slash', () => {
    expect(makeService().publicUrl('raw/abc.mp4')).toBe(
      'http://127.0.0.1:8888/buckets/app/raw/abc.mp4',
    );
  });
});
