import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Repository } from 'typeorm';
import { MediaAsset } from '../media/media.entity.js';
import { StorageService } from '../storage/storage.service.js';

/** Default ffmpeg/ffprobe binary names (overridable via env). */
const DEFAULT_FFMPEG_PATH = 'ffmpeg';
const DEFAULT_FFPROBE_PATH = 'ffprobe';

/** HLS segment duration, in seconds. */
const HLS_SEGMENT_SECONDS = 4;

/** Output height of the single-rendition MVP (ABR is a follow-up). */
const HLS_TARGET_HEIGHT = 720;

/**
 * Runs the ffmpeg HLS transcode for uploaded videos.
 *
 * Lives only in the worker process: it downloads the raw object from storage,
 * splits it into HLS segments, uploads them back to storage and advances the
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
      await this.runFfmpeg(
        asset.id,
        durationSeconds,
        inputPath,
        outDir,
        (progress) => this.assets.update({ id: asset.id }, { progress }),
      );
      await this.uploadHls(asset.id, outDir);

      await this.assets.update(
        { id: asset.id },
        {
          status: 'ready',
          progress: 100,
          durationSeconds,
          playbackUrl: this.storage.publicUrl(`hls/${asset.id}/index.m3u8`),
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
   * Runs ffmpeg, forwarding parsed progress (0-99) to the callback.
   *
   * @param assetId - Video asset id (used for the HLS public base URL).
   * @param durationSeconds - Probed media duration, used to scale progress.
   * @param inputPath - Downloaded raw file.
   * @param outDir - Directory ffmpeg writes the playlist/segments into.
   * @param onProgress - Throttled progress callback (0-99).
   */
  private runFfmpeg(
    assetId: string,
    durationSeconds: number,
    inputPath: string,
    outDir: string,
    onProgress: (percent: number) => Promise<unknown>,
  ): Promise<void> {
    const baseUrl = `${this.storage.publicUrl(`hls/${assetId}`)}/`;
    const args = [
      '-y',
      '-i',
      inputPath,
      '-vf',
      `scale=-2:${HLS_TARGET_HEIGHT}`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ac',
      '2',
      '-f',
      'hls',
      '-hls_time',
      String(HLS_SEGMENT_SECONDS),
      '-hls_playlist_type',
      'vod',
      '-hls_flags',
      'independent_segments',
      '-hls_segment_filename',
      join(outDir, 'seg_%03d.ts'),
      '-hls_base_url',
      baseUrl,
      '-progress',
      'pipe:1',
      '-nostats',
      '-loglevel',
      'error',
      join(outDir, 'index.m3u8'),
    ];

    return new Promise<void>((resolve, reject) => {
      const child = spawn(this.ffmpegPath, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const totalMicros = durationSeconds * 1_000_000;
      let stderr = '';
      let lastPercent = -1;

      child.stdout.on('data', (chunk: Buffer) => {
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

      child.stderr.on('data', (chunk: Buffer) => {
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

  /** Uploads the playlist and segments produced by ffmpeg. */
  private async uploadHls(assetId: string, outDir: string): Promise<void> {
    const files = await readdir(outDir);
    // Playlist last so a partially-written HLS directory never has a live
    // playlist pointing at missing segments.
    const ordered = files.sort((a, b) => {
      if (a.endsWith('.m3u8')) {
        return 1;
      }
      if (b.endsWith('.m3u8')) {
        return -1;
      }
      return a.localeCompare(b);
    });

    for (const file of ordered) {
      const contentType = file.endsWith('.m3u8')
        ? 'application/vnd.apple.mpegurl'
        : 'video/mp2t';
      await this.storage.put(
        `hls/${assetId}/${file}`,
        createReadStream(join(outDir, file)),
        { contentType },
      );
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
