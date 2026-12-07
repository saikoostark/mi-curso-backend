import type { ConfigService } from '@nestjs/config';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Repository } from 'typeorm';
import type { StorageService } from '../storage/storage.service.js';
import type { MediaAsset } from '../media/media.entity.js';
import { TranscodeService, ladderFor } from './transcode.service.js';

vi.mock('node:child_process', () => ({
  spawn: vi.fn(),
  spawnSync: vi.fn(),
}));

const OWNER_ID = 'owner-id';

/** Builds a full-ish video asset row for worker tests. */
function asset(partial: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: 'asset-id',
    ownerId: OWNER_ID,
    kind: 'video',
    status: 'uploaded',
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

/** Minimal child-process shape used by the service under test. */
interface FakeChild extends EventEmitter {
  stdout: EventEmitter;
  stderr: EventEmitter;
}

/** Creates a fake child process whose streams are EventEmitters. */
function fakeChild(): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  return child;
}

/** Scratch dirs created by `buildService`, cleaned in `afterAll`. */
const tmpDirs: string[] = [];

interface Harness {
  service: TranscodeService;
  findOne: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  get: ReturnType<typeof vi.fn>;
  put: ReturnType<typeof vi.fn>;
  publicUrl: ReturnType<typeof vi.fn>;
}

/** Builds the service with mocked collaborators and a scratch tmp dir. */
async function buildService(
  overrides: { findOne?: unknown } = {},
): Promise<Harness> {
  const tmp = await mkdtemp(join(tmpdir(), 'micurso-transcode-'));
  tmpDirs.push(tmp);

  const findOne = vi
    .fn()
    .mockResolvedValue(
      overrides.findOne !== undefined ? overrides.findOne : asset(),
    );
  const update = vi.fn().mockResolvedValue({});
  const get = vi.fn().mockResolvedValue(Readable.from('video-bytes'));
  const put = vi.fn().mockResolvedValue(undefined);
  const publicUrl = vi.fn((key: string) => `http://pub/${key}`);

  const assets = {
    findOne,
    update,
  } as unknown as Repository<MediaAsset>;

  const storage = {
    get,
    put,
    publicUrl,
  } as unknown as StorageService;

  const config = {
    get: (key: string) => (key === 'HLS_TMP_DIR' ? tmp : undefined),
  } as unknown as ConfigService;

  const service = new TranscodeService(assets, storage, config);
  return { service, findOne, update, get, put, publicUrl };
}

describe('TranscodeService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(spawnSync).mockImplementation(((
      _command: string,
      args?: readonly string[],
    ) => {
      const joined = (args ?? []).join(' ');
      if (joined.includes('format=duration')) {
        return { stdout: '10.0\n' };
      }
      if (joined.includes('stream=height')) {
        return { stdout: '720\n' };
      }
      if (joined.includes('stream=index')) {
        return { stdout: '1\n' };
      }
      return { stdout: '' };
    }) as unknown as typeof spawnSync);
  });

  it('transcodes an uploaded video to ready with the public playlist', async () => {
    const { service, update, get } = await buildService();

    vi.mocked(spawn).mockImplementation(() => {
      const child = fakeChild();
      setImmediate(() => {
        child.stdout.emit('data', Buffer.from('out_time_ms=5000000\n'));
        child.emit('close', 0);
      });
      return child as unknown as ReturnType<typeof spawn>;
    });

    await service.transcode('asset-id');

    expect(get).toHaveBeenCalledWith('raw/asset-id.mp4');
    expect(update).toHaveBeenCalledWith(
      { id: 'asset-id' },
      expect.objectContaining({ status: 'processing', progress: 0 }),
    );
    expect(update).toHaveBeenCalledWith(
      { id: 'asset-id' },
      expect.objectContaining({
        status: 'ready',
        progress: 100,
        durationSeconds: 10,
        playbackUrl: 'http://pub/hls/asset-id/master.m3u8',
      }),
    );
  });

  it('encodes a 144p-720p ladder with a master playlist', async () => {
    const { service } = await buildService();
    const calls: string[][] = [];

    vi.mocked(spawn).mockImplementation(((
      _command: string,
      args?: readonly string[],
    ) => {
      calls.push([...(args ?? [])]);
      const child = fakeChild();
      setImmediate(() => child.emit('close', 0));
      return child;
    }) as unknown as typeof spawn);

    await service.transcode('asset-id');

    const args = calls[0].join(' ');
    for (const height of [144, 240, 360, 480, 720]) {
      expect(args).toContain(`scale=-2:${height}`);
    }
    expect(args).toContain('v:0,a:0');
    expect(args).toContain('-master_pl_name master.m3u8');
    expect(args).toContain('-force_key_frames expr:gte(t,n_forced*4)');
  });

  it('drops rungs above the source and keeps an odd source height even', () => {
    expect(ladderFor(720).map((rung) => rung.height)).toEqual([
      144, 240, 360, 480, 720,
    ]);
    expect(ladderFor(1080).map((rung) => rung.height)).toEqual([
      144, 240, 360, 480, 720, 1080,
    ]);
    expect(ladderFor(2160).map((rung) => rung.height)).toEqual([
      144, 240, 360, 480, 720, 1080, 1440, 2160,
    ]);
    expect(ladderFor(4000).map((rung) => rung.height)).toEqual([
      144, 240, 360, 480, 720, 1080, 1440, 2160,
    ]);
    expect(ladderFor(480).map((rung) => rung.height)).toEqual([
      144, 240, 360, 480,
    ]);
    expect(ladderFor(600).map((rung) => rung.height)).toEqual([
      144, 240, 360, 480, 600,
    ]);
    expect(ladderFor(101).map((rung) => rung.height)).toEqual([100]);
  });

  it('reports progress while ffmpeg runs', async () => {
    const { service, update } = await buildService();

    vi.mocked(spawn).mockImplementation(() => {
      const child = fakeChild();
      setImmediate(() => {
        child.stdout.emit('data', Buffer.from('out_time_ms=5000000\n'));
        child.emit('close', 0);
      });
      return child as unknown as ReturnType<typeof spawn>;
    });

    await service.transcode('asset-id');

    expect(update).toHaveBeenCalledWith({ id: 'asset-id' }, { progress: 50 });
  });

  it('marks the asset failed when ffmpeg exits non-zero', async () => {
    const { service, update } = await buildService();

    vi.mocked(spawn).mockImplementation(() => {
      const child = fakeChild();
      setImmediate(() => {
        child.stderr.emit('data', Buffer.from('boom'));
        child.emit('close', 1);
      });
      return child as unknown as ReturnType<typeof spawn>;
    });

    await service.transcode('asset-id');

    expect(update).toHaveBeenCalledWith(
      { id: 'asset-id' },
      expect.objectContaining({ status: 'failed', errorMessage: 'boom' }),
    );
  });

  it('ignores non-video assets and unknown ids', async () => {
    const image = await buildService({ findOne: asset({ kind: 'image' }) });
    await image.service.transcode('asset-id');
    expect(image.update).not.toHaveBeenCalled();

    const missing = await buildService({ findOne: null });
    await missing.service.transcode('asset-id');
    expect(missing.update).not.toHaveBeenCalled();
  });

  it('does not reprocess an asset already past uploaded', async () => {
    const { service, update } = await buildService({
      findOne: asset({ status: 'processing' }),
    });

    await service.transcode('asset-id');

    expect(update).not.toHaveBeenCalled();
  });
});

/** Cleans the scratch dirs at the end of the suite (best-effort). */
afterAll(async () => {
  await Promise.all(
    tmpDirs.map((dir) => rm(dir, { recursive: true, force: true })),
  );
});
