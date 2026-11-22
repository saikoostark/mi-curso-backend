import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdentityModule } from '../identity/identity.module.js';
import { StorageModule } from '../storage/storage.module.js';
import { MediaController } from './media.controller.js';
import { MEDIA_PUBLISHER, MEDIA_TRANSCODE_QUEUE } from './media.constants.js';
import { MediaAsset } from './media.entity.js';
import { MediaService } from './media.service.js';

/**
 * Media assets: presigned uploads, records and the RabbitMQ publisher that
 * hands videos off to the transcode worker.
 *
 * `StorageModule` binds the SeaweedFS adapter; `IdentityModule` exports the
 * guards used by the controller.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([MediaAsset]),
    StorageModule,
    IdentityModule,
    ClientsModule.registerAsync([
      {
        name: MEDIA_PUBLISHER,
        inject: [ConfigService],
        useFactory: (config: ConfigService) => ({
          transport: Transport.RMQ,
          options: {
            urls: [config.getOrThrow<string>('RABBITMQ_URL')],
            queue: MEDIA_TRANSCODE_QUEUE,
            // RabbitMQ 4.x rejects transient (non-durable, non-exclusive)
            // queues, so the transcode queue is declared durable.
            queueOptions: { durable: true },
          },
        }),
      },
    ]),
  ],
  controllers: [MediaController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
