import { Controller } from '@nestjs/common';
import { EventPattern } from '@nestjs/microservices';
import { MEDIA_VIDEO_UPLOADED_EVENT } from '../media/media.constants.js';
import { TranscodeService } from './transcode.service.js';

/** RabbitMQ payload emitted when a video upload is confirmed. */
export interface VideoUploadedEvent {
  assetId: string;
}

/**
 * RabbitMQ consumer for the transcode worker process.
 *
 * The worker runs in a separate process (see `src/worker.ts`) so long-running
 * ffmpeg jobs never block the HTTP application thread.
 */
@Controller()
export class TranscodeController {
  constructor(private readonly transcode: TranscodeService) {}

  @EventPattern(MEDIA_VIDEO_UPLOADED_EVENT)
  async onVideoUploaded(payload: VideoUploadedEvent): Promise<void> {
    await this.transcode.transcode(payload.assetId);
  }
}
