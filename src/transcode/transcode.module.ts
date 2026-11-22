import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '../database/database.module.js';
import { User } from '../identity/users/user.entity.js';
import { MediaAsset } from '../media/media.entity.js';
import { StorageModule } from '../storage/storage.module.js';
import { TranscodeController } from './transcode.controller.js';
import { TranscodeService } from './transcode.service.js';

/**
 * Worker-side module: database, storage and the ffmpeg transcode consumer.
 *
 * Imported only by `src/worker.ts`; it re-loads `.env` (needed because the
 * microservice options are read before Nest compiles the module) and brings its
 * own `DatabaseModule`/`StorageModule` graph so the worker can run standalone.
 * `User` is registered alongside `MediaAsset` because the asset's `owner`
 * relation needs the target entity in the worker's metadata.
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    StorageModule,
    TypeOrmModule.forFeature([MediaAsset, User]),
  ],
  controllers: [TranscodeController],
  providers: [TranscodeService],
})
export class TranscodeModule {}
