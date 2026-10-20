import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AuthenticatedUser } from '../../identity/decorators/current-user.decorator.js';
import { CreatorRequest } from '../../identity/creator-requests/creator-request.entity.js';
import type { CreatorRequestView } from '../../identity/creator-requests/creator-request.view.js';
import { CREATOR_REQUEST_ERRORS } from '../../identity/creator-requests/creator-requests.error-codes.js';
import { UsersService } from '../../identity/users/users.service.js';
import { User } from '../../identity/users/user.entity.js';
import { SuperuserProtectionPolicy } from '../users/users.policies.js';
import { AdminCreatorRequestsReadService } from './admin-creator-requests-read.service.js';
import type {
  AdminCreatorRequestListOptions,
  AdminCreatorRequestPage,
} from './admin-creator-requests-read.service.js';
import type { RejectCreatorRequestDto } from './dto/review-creator-request.dto.js';

/**
 * Administration use cases for content-creator onboarding.
 *
 * Approval and rejection lock the application row inside a transaction and
 * stamp the reviewing admin. Approval flips `users.isContentCreator` in the
 * same transaction, so a request can never be approved without the capability
 * (or vice versa). Revocation is a separate explicit action; generic user
 * updates deliberately cannot write the flag.
 */
@Injectable()
export class AdminCreatorRequestsService {
  constructor(
    private readonly reads: AdminCreatorRequestsReadService,
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly superuserProtection: SuperuserProtectionPolicy,
  ) {}

  /**
   * Lists creator requests for the admin queue.
   *
   * @param options - Paging and filters.
   * @returns The page of views and total matches.
   */
  list(
    options: AdminCreatorRequestListOptions,
  ): Promise<AdminCreatorRequestPage> {
    return this.reads.list(options);
  }

  /**
   * Loads one request with its applicant summary.
   *
   * @param id - Creator-request id.
   * @returns The view.
   * @throws NotFoundException when no such request exists.
   */
  async detail(id: string): Promise<CreatorRequestView> {
    const view = await this.reads.detail(id);
    if (!view) {
      throw requestNotFound();
    }

    return view;
  }

  /**
   * Approves a pending application and grants the content-creator flag.
   *
   * @param actor - Reviewing admin.
   * @param id - Creator-request id.
   * @returns The approved request view.
   * @throws NotFoundException when no such request exists.
   * @throws ConflictException when the request is not pending.
   * @throws ForbiddenException when a non-superuser targets a superuser.
   */
  async approve(
    actor: AuthenticatedUser,
    id: string,
  ): Promise<CreatorRequestView> {
    return this.review(actor, id, 'approved');
  }

  /**
   * Rejects a pending application, optionally with a reason.
   *
   * @param actor - Reviewing admin.
   * @param id - Creator-request id.
   * @param dto - Optional rejection reason.
   * @returns The rejected request view.
   * @throws NotFoundException when no such request exists.
   * @throws ConflictException when the request is not pending.
   * @throws ForbiddenException when a non-superuser targets a superuser.
   */
  async reject(
    actor: AuthenticatedUser,
    id: string,
    dto: RejectCreatorRequestDto,
  ): Promise<CreatorRequestView> {
    return this.review(actor, id, 'rejected', dto.reason ?? null);
  }

  /**
   * Revokes the content-creator flag from an account.
   *
   * Idempotent: revoking an account that already lacks the capability is not an
   * error. Reviewed request history is left untouched.
   *
   * @param actor - Reviewing admin.
   * @param userId - Target account.
   * @throws NotFoundException when the account does not exist.
   * @throws ForbiddenException when a non-superuser targets a superuser.
   */
  async revoke(
    actor: AuthenticatedUser,
    userId: string,
  ): Promise<{ message: string }> {
    const user = await this.users.getById(userId);
    this.superuserProtection.assertCanModify(actor, user);
    await this.users.setContentCreator(userId, false);

    return { message: 'Content-creator capability revoked.' };
  }

  /**
   * Shared transactional review path.
   *
   * The request row is locked so two admins cannot decide the same application
   * concurrently; only pending rows are mutable.
   */
  private async review(
    actor: AuthenticatedUser,
    id: string,
    status: 'approved' | 'rejected',
    rejectionReason: string | null = null,
  ): Promise<CreatorRequestView> {
    await this.dataSource.transaction(async (manager) => {
      const request = await manager.getRepository(CreatorRequest).findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!request) {
        throw requestNotFound();
      }

      if (request.status !== 'pending') {
        throw new ConflictException({
          code: CREATOR_REQUEST_ERRORS.requestNotPending,
          message: 'This creator request has already been reviewed.',
        });
      }

      const user = await manager.getRepository(User).findOne({
        where: { id: request.userId },
      });
      if (!user) {
        throw requestNotFound();
      }

      this.superuserProtection.assertCanModify(actor, user);

      request.status = status;
      request.rejectionReason = status === 'rejected' ? rejectionReason : null;
      request.reviewedByUserId = actor.id;
      request.reviewedAt = new Date();
      await manager.getRepository(CreatorRequest).save(request);

      if (status === 'approved') {
        await this.users.setContentCreator(user.id, true, manager);
      }
    });

    return this.detail(id);
  }
}

/** Builds the canonical missing-request error. */
function requestNotFound(): NotFoundException {
  return new NotFoundException({
    code: CREATOR_REQUEST_ERRORS.requestNotFound,
    message: 'Creator request not found.',
  });
}
