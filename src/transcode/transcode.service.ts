import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Repository } from 'typeorm';
import { MediaAsset } from '../media/media.entity.js';
import { StorageService } from '../storage/storage.service.js';

/** Default ffmpeg/ffprobe binary names (overridable via env). */
const DEFAULT_FFMPEG_PATH = 'ffmpeg';
const DEFAULT_FFPROBE_PATH = 'ffprobe';

/** HLS segment duration, in seconds. */
const HLS_SEGMENT_SECONDS = 4;

/** Tallest rendition the pipeline produces; sources above it are downscaled. */
const HLS_TOP_HEIGHT = 2160;

/** One rendition of the adaptive ladder. */
interface Rendition {
  height: number;
  videoKbps: number;
  audioKbps: number;
}

/**
 * The adaptive bitrate ladder, lowest rung first.
 *
 * Players pick a rung from the master playlist's BANDWIDTH attribute, so a
 * slow connection stays on 144p and a good one moves up to 720p without
 * reloading. Every rung shares the same 4-second segment boundaries, which is
 * what makes switching seamless.
 */
const HLS_LADDER: readonly Rendition[] = [
  { height: 144, videoKbps: 200, audioKbps: 64 },
  { height: 240, videoKbps: 400, audioKbps: 96 },
  { height: 360, videoKbps: 800, audioKbps: 128 },
  { height: 480, videoKbps: 1400, audioKbps: 128 },
  { height: 720, videoKbps: 2800, audioKbps: 192 },
  { height: 1080, videoKbps: 5000, audioKbps: 192 },
  { height: 1440, videoKbps: 9000, audioKbps: 192 },
  { height: 2160, videoKbps: 16000, audioKbps: 192 },
];

/**
 * Runs the ffmpeg HLS transcode for uploaded videos.
 *
 * Lives only in the worker process: it downloads the raw object from storage,
 * splits it into a multi-rendition HLS ladder (144p through 4K, capped at the
 * source height), uploads the segments with a `master.m3u8`, and advances the
 * asset `status`/`progress` so the frontend can poll realtime staging state.
 */
@Injectable()
export class TranscodeService {
  private readonly logger = new Logger(TranscodeService.name);

  constructor(
    @InjectRepository(MediaAsset)
    private readonly assets: Repository<MediaAsset>,
    private readonly storage: StorageService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Transcodes one uploaded video asset to HLS.
   *
   * Idempotent: only assets in `uploaded` are processed, so a redelivered event
   * is a no-op. Failures leave the asset `failed` with a sanitized message.
   *
   * @param assetId - Media asset id.
   */
  async transcode(assetId: string): Promise<void> {
    const asset = await this.assets.findOne({ where: { id: assetId } });
    if (!asset) {
      this.logger.warn(`transcode skipped: asset ${assetId} not found`);
      return;
    }
    if (asset.kind !== 'video' || asset.status !== 'uploaded') {
      return;
    }

    await this.assets.update(
      { id: asset.id },
      { status: 'processing', progress: 0 },
    );

    const workDir = join(this.tmpDir, asset.id);
    const inputPath = join(workDir, `input${extensionOf(asset.storageKey)}`);
    const outDir = join(workDir, 'hls');

    try {
      await mkdir(outDir, { recursive: true });

      await pipeline(
        await this.storage.get(asset.storageKey),
        createWriteStream(inputPath),
      );

      const durationSeconds = this.probeDuration(inputPath);
      const renditions = ladderFor(this.probeHeight(inputPath));
      const hasAudio = this.probeHasAudio(inputPath);

      // ffmpeg writes `stream_%v` into these directories but never creates them.
      for (let index = 0; index < renditions.length; index += 1) {
        await mkdir(join(outDir, `stream_${index}`), { recursive: true });
      }

      await this.runFfmpeg(
        durationSeconds,
        inputPath,
        outDir,
        renditions,
        hasAudio,
        (progress) => this.assets.update({ id: asset.id }, { progress }),
      );
      await normalizePlaylists(outDir);
      this.writePoster(inputPath, outDir, durationSeconds);
      await this.uploadHls(asset.id, outDir);

      await this.assets.update(
        { id: asset.id },
        {
          status: 'ready',
          progress: 100,
          durationSeconds,
          playbackUrl: this.storage.publicUrl(`hls/${asset.id}/master.m3u8`),
          errorMessage: null,
        },
      );
    } catch (error) {
      this.logger.error(
        `transcode failed for asset ${asset.id}: ${messageOf(error)}`,
      );
      await this.assets.update(
        { id: asset.id },
        {
          status: 'failed',
          errorMessage: messageOf(error),
        },
      );
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(
        () => undefined,
      );
    }
  }

  /**
   * Runs ffmpeg once for every rendition, forwarding parsed progress (0-99).
   *
   * A single process keeps the renditions frame-aligned: all outputs share the
   * same forced keyframe boundaries, so a player can switch rungs mid-stream.
   *
   * @param durationSeconds - Probed media duration, used to scale progress.
   * @param inputPath - Downloaded raw file.
   * @param outDir - Directory ffmpeg writes the playlists/segments into.
   * @param renditions - Ladder to encode, lowest rung first.
   * @param hasAudio - Whether the source has an audio stream to map.
   * @param onProgress - Throttled progress callback (0-99).
   */
  private runFfmpeg(
    durationSeconds: number,
    inputPath: string,
    outDir: string,
    renditions: Rendition[],
    hasAudio: boolean,
    onProgress: (percent: number) => Promise<unknown>,
  ): Promise<void> {
    const args = buildFfmpegArgs({ inputPath, outDir, renditions, hasAudio });

    return new Promise<void>((resolve, reject) => {
      const child = spawn(this.ffmpegPath, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const totalMicros = durationSeconds * 1_000_000;
      let stderr = '';
      let lastPercent = -1;

      child.stdout?.on('data', (chunk: Buffer) => {
        if (totalMicros <= 0) {
          return;
        }
        const match = /out_time_ms=(\d+)/.exec(chunk.toString());
        if (!match) {
          return;
        }
        const percent = Math.min(
          99,
          Math.floor((Number(match[1]) / totalMicros) * 100),
        );
        if (percent > lastPercent) {
          lastPercent = percent;
          void onProgress(percent);
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });

      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(stderr.trim() || `ffmpeg exited with code ${code}`));
        }
      });
    });
  }

  /** Reads the media duration in whole seconds via ffprobe. */
  private probeDuration(inputPath: string): number {
    const result = spawnSync(
      this.ffprobePath,
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        inputPath,
      ],
      { encoding: 'utf8' },
    );

    const parsed = Number.parseFloat(result.stdout.trim());
    return Number.isFinite(parsed) ? Math.max(1, Math.round(parsed)) : 0;
  }

  /** Reads the source video height; 0 when it cannot be determined. */
  private probeHeight(inputPath: string): number {
    const result = spawnSync(
      this.ffprobePath,
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=height',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        inputPath,
      ],
      { encoding: 'utf8' },
    );

    const parsed = Number.parseInt(result.stdout.trim(), 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  /** True when the source has at least one audio stream. */
  private probeHasAudio(inputPath: string): boolean {
    const result = spawnSync(
      this.ffprobePath,
      [
        '-v',
        'error',
        '-select_streams',
        'a:0',
        '-show_entries',
        'stream=index',
        '-of',
        'csv=p=0',
        inputPath,
      ],
      { encoding: 'utf8' },
    );

    return result.stdout.trim().length > 0;
  }

  /**
   * Cuts one frame out of the source as `poster.jpg`, used as the lesson
   * thumbnail when the author uploads no image of their own.
   *
   * Best effort: a failed extraction leaves the video playable and only costs
   * the automatic thumbnail, so it never fails the transcode.
   *
   * @param inputPath - Downloaded raw file.
   * @param outDir - HLS output directory; the poster is uploaded with it.
   * @param durationSeconds - Probed duration, used to skip past the intro.
   */
  private writePoster(
    inputPath: string,
    outDir: string,
    durationSeconds: number,
  ): void {
    const at = Math.min(30, Math.max(0.5, durationSeconds * 0.1));
    try {
      const result = spawnSync(
        this.ffmpegPath,
        [
          '-y',
          '-ss',
          at.toFixed(2),
          '-i',
          inputPath,
          '-frames:v',
          '1',
          '-vf',
          'scale=1280:-2',
          '-q:v',
          '4',
          join(outDir, 'poster.jpg'),
        ],
        { encoding: 'utf8' },
      );
      if (result.status !== 0) {
        this.logger.warn(
          `poster extraction failed: ${(result.stderr ?? '').trim().slice(0, 500)}`,
        );
      }
    } catch (error) {
      this.logger.warn(`poster extraction failed: ${messageOf(error)}`);
    }
  }

  /** Uploads every playlist and segment, master playlist last. */
  private async uploadHls(assetId: string, outDir: string): Promise<void> {
    const files = await listFiles(outDir);
    // Segments first, then variant playlists, then the master: a partially
    // uploaded ladder never has a live playlist pointing at missing segments.
    const ordered = files.sort(
      (a, b) => playlistRank(a) - playlistRank(b) || a.localeCompare(b),
    );

    for (const file of ordered) {
      const contentType = file.endsWith('.m3u8')
        ? 'application/vnd.apple.mpegurl'
        : file.endsWith('.jpg')
          ? 'image/jpeg'
          : 'video/mp2t';
      const key = `hls/${assetId}/${file.split(sep).join('/')}`;
      await this.storage.put(key, createReadStream(join(outDir, file)), {
        contentType,
      });
    }
  }

  private get tmpDir(): string {
    return (
      this.config.get<string>('HLS_TMP_DIR') ??
      join(process.cwd(), 'var', 'hls-tmp')
    );
  }

  private get ffmpegPath(): string {
    return this.config.get<string>('FFMPEG_PATH') ?? DEFAULT_FFMPEG_PATH;
  }

  private get ffprobePath(): string {
    return this.config.get<string>('FFPROBE_PATH') ?? DEFAULT_FFPROBE_PATH;
  }
}

/** Inputs for one ffmpeg adaptive HLS encode. */
export interface FfmpegArgsInput {
  inputPath: string;
  outDir: string;
  renditions: Rendition[];
  hasAudio: boolean;
}

/**
 * Builds the ffmpeg argument list for the ABR ladder.
 *
 * Exported so the pipeline can be exercised against real media without
 * standing up the worker, and so the shape of the command stays testable.
 *
 * @param input - Source file, output directory, ladder and audio presence.
 * @returns Arguments to pass to the ffmpeg binary (without `-y`).
 */
export function buildFfmpegArgs({
  inputPath,
  outDir,
  renditions,
  hasAudio,
}: FfmpegArgsInput): string[] {
  const splitInputs = renditions.map((_, i) => `[v${i}in]`).join('');
  const filter = [
    `[0:v]split=${renditions.length}${splitInputs}`,
    ...renditions.map(
      (rendition, i) => `[v${i}in]scale=-2:${rendition.height}[v${i}]`,
    ),
  ].join(';');

  const args = ['-y', '-i', inputPath, '-filter_complex', filter];
  for (let i = 0; i < renditions.length; i += 1) {
    args.push('-map', `[v${i}]`);
    if (hasAudio) {
      args.push('-map', '0:a:0');
    }
  }

  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-profile:v',
    'main',
    '-pix_fmt',
    'yuv420p',
  );
  for (let i = 0; i < renditions.length; i += 1) {
    const { videoKbps } = renditions[i];
    args.push(
      `-b:v:${i}`,
      `${videoKbps}k`,
      `-maxrate:v:${i}`,
      `${Math.round(videoKbps * 1.1)}k`,
      `-bufsize:v:${i}`,
      `${videoKbps * 2}k`,
    );
  }

  if (hasAudio) {
    args.push('-c:a', 'aac', '-ac', '2');
    for (let i = 0; i < renditions.length; i += 1) {
      args.push(`-b:a:${i}`, `${renditions[i].audioKbps}k`);
    }
  }

  args.push(
    '-f',
    'hls',
    '-hls_time',
    String(HLS_SEGMENT_SECONDS),
    '-hls_playlist_type',
    'vod',
    '-hls_list_size',
    '0',
    '-hls_flags',
    'independent_segments',
    '-hls_segment_filename',
    join(outDir, 'stream_%v', 'seg_%03d.ts'),
    // One master playlist whose variants live in `stream_<n>/index.m3u8`.
    '-master_pl_name',
    'master.m3u8',
    // Align keyframes to segment boundaries across every rendition.
    '-force_key_frames',
    `expr:gte(t,n_forced*${HLS_SEGMENT_SECONDS})`,
    '-var_stream_map',
    renditions
      .map((_, i) => (hasAudio ? `v:${i},a:${i}` : `v:${i}`))
      .join(' '),
    '-progress',
    'pipe:1',
    '-nostats',
    '-loglevel',
    'error',
    join(outDir, 'stream_%v', 'index.m3u8'),
  );

  return args;
}

/**
 * Picks the ladder rungs for one source.
 *
 * Rungs above the source height are dropped (never upscale), and a source
 * between rungs gets one extra rendition at its own height so quality is not
 * silently capped below the upload. Sources under 144p get a single rendition.
 *
 * @param sourceHeight - Probed video height, or 0 when unknown.
 * @returns Renditions to encode, lowest first.
 */
export function ladderFor(sourceHeight: number): Rendition[] {
  if (!Number.isFinite(sourceHeight) || sourceHeight <= 0) {
    return HLS_LADDER.map((rung) => ({ ...rung }));
  }

  const capped = Math.min(Math.floor(sourceHeight), HLS_TOP_HEIGHT);
  const even = capped % 2 === 0 ? capped : capped - 1;

  if (even < HLS_LADDER[0].height) {
    return [
      {
        height: Math.max(2, even),
        videoKbps: HLS_LADDER[0].videoKbps,
        audioKbps: HLS_LADDER[0].audioKbps,
      },
    ];
  }

  const picked = HLS_LADDER.filter((rung) => rung.height <= even).map(
    (rung) => ({ ...rung }),
  );
  const top = picked[picked.length - 1];
  if (even > top.height) {
    const areaRatio = (even * even) / (top.height * top.height);
    picked.push({
      height: even,
      videoKbps: Math.min(16_000, Math.round(top.videoKbps * areaRatio)),
      audioKbps: top.audioKbps,
    });
  }
  return picked;
}

/**
 * Upload ordering: 0 for segments, 1 for variant playlists, 2 for the master.
 *
 * @param file - Relative path inside the HLS output directory.
 */
function playlistRank(file: string): number {
  if (!file.endsWith('.m3u8')) {
    return 0;
  }
  return file === 'master.m3u8' ? 2 : 1;
}

/**
 * Rewrites backslashes in generated playlists to `/`.
 *
 * ffmpeg on Windows writes the variant URI as `stream_0\index.m3u8` in the
 * master playlist. A backslash is not a valid URL separator, so every player
 * would fail to fetch the renditions; playlists are always relative URIs.
 *
 * @param outDir - HLS output directory.
 */
export async function normalizePlaylists(outDir: string): Promise<void> {
  const files = await listFiles(outDir);
  for (const file of files) {
    if (!file.endsWith('.m3u8')) {
      continue;
    }
    const path = join(outDir, file);
    const text = await readFile(path, 'utf8');
    const normalized = text.replace(/\\/g, '/');
    if (normalized !== text) {
      await writeFile(path, normalized, 'utf8');
    }
  }
}

/**
 * Lists files below a directory, as paths relative to it.
 *
 * @param root - Directory to walk.
 * @param prefix - Current subdirectory relative to `root`.
 */
async function listFiles(root: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const relative = prefix ? join(prefix, entry.name) : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listFiles(root, relative)));
    } else {
      files.push(relative);
    }
  }

  return files;
}

/** Returns the extension of a storage key, including the dot, or ''. */
function extensionOf(storageKey: string): string {
  const index = storageKey.lastIndexOf('.');
  return index >= 0 ? storageKey.slice(index) : '';
}

/** Coerces an error to a message, truncating it for storage. */
function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 2000);
}
