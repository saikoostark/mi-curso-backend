import { Module } from '@nestjs/common';
import { SeaweedFsStorageService } from './seaweedfs-storage.service.js';
import { StorageService } from './storage.service.js';

/**
 * Binds the object-storage port to the SeaweedFS S3 adapter.
 *
 * Consumers inject `StorageService`; the concrete adapter is referenced only
 * here (same idiom as `EmailModule` and `CacheModule`).
 */
@Module({
  providers: [{ provide: StorageService, useClass: SeaweedFsStorageService }],
  exports: [StorageService],
})
export class StorageModule {}
