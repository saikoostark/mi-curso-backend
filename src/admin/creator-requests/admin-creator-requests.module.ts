import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CreatorRequest } from '../../identity/creator-requests/creator-request.entity.js';
import { IdentityModule } from '../../identity/identity.module.js';
import { UserProfile } from '../../identity/users/user-profile.entity.js';
import { User } from '../../identity/users/user.entity.js';
import { AdminUsersModule } from '../users/admin-users.module.js';
import { AdminCreatorRequestsReadService } from './admin-creator-requests-read.service.js';
import { AdminCreatorRequestsController } from './admin-creator-requests.controller.js';
import { AdminCreatorRequestsService } from './admin-creator-requests.service.js';
import { ContentCreatorsController } from './content-creators.controller.js';
import {
  CanReadCreatorRequests,
  CanReviewCreatorRequests,
} from './creator-requests.guards.js';

/**
 * Admin review of content-creator applications and capability revocation.
 *
 * Composes the identity creator-request/account primitives and reuses the
 * shared superuser protection policy from `AdminUsersModule`.
 */
@Module({
  imports: [
    IdentityModule,
    AdminUsersModule,
    TypeOrmModule.forFeature([CreatorRequest, User, UserProfile]),
  ],
  controllers: [AdminCreatorRequestsController, ContentCreatorsController],
  providers: [
    AdminCreatorRequestsReadService,
    AdminCreatorRequestsService,
    CanReadCreatorRequests,
    CanReviewCreatorRequests,
  ],
})
export class AdminCreatorRequestsModule {}
