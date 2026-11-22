import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { loadEnvFile } from 'node:process';
import { MEDIA_TRANSCODE_QUEUE } from './media/media.constants.js';
import { TranscodeModule } from './transcode/transcode.module.js';

/**
 * Transcode worker entry point.
 *
 * Runs in a separate process from the HTTP app (`npm run start:worker`, or
 * `npm run start:worker:dev` for watch mode). It loads `.env` itself (a no-op
 * when the environment is already injected) so the RabbitMQ URL is available
 * before the microservice options are read, then consumes
 * `media.video.uploaded` events and runs ffmpeg HLS segmentation without
 * blocking the API.
 */
async function bootstrap() {
  try {
    loadEnvFile('.env');
  } catch {
    // No .env file (production): configuration comes from the environment.
  }

  const app = await NestFactory.createMicroservice<MicroserviceOptions>(
    TranscodeModule,
    {
      transport: Transport.RMQ,
      options: {
        urls: [process.env.RABBITMQ_URL ?? 'amqp://localhost:5672'],
        queue: MEDIA_TRANSCODE_QUEUE,
        // RabbitMQ 4.x rejects transient (non-durable, non-exclusive) queues,
        // so the transcode queue is declared durable.
        queueOptions: { durable: true },
      },
    },
  );

  await app.listen();
}

await bootstrap();
