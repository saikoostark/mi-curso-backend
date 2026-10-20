import {
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { uniqueViolationConstraint } from '../../database/unique-violation.js';
import { AUTH_ERRORS } from '../auth/auth.error-codes.js';
import { UserProfilesService } from '../users/user-profiles.service.js';
import { UsersService } from '../users/users.service.js';
import { CreatorRequest } from './creator-request.entity.js';
import {
  CreatorRequestView,
  toCreatorRequestView,
} from './creator-request.view.js';
import { CREATOR_REQUEST_ERRORS } from './creator-requests.error-codes.js';
import type { CreateCreatorRequestDto } from './dto/create-creator-request.dto.js';

/** Partial unique index that enforces one pending application per account. */
const PENDING_CREATOR_REQUEST_INDEX = 'uq_creator_requests_pending_user';

/**
 * Self-service side of content-creator onboarding.
 *
 * A verified account applies with a motivation; the row then waits for an
 * admin decision. Applications are append-only and a rejected applicant may
 * apply again, while a pending or already-granted applicant is refused.
 */
@Injectable()
export class CreatorRequestsService {
  constructor(
    @InjectRepository(CreatorRequest)
    private readonly requests: Repository<CreatorRequest>,
    private readonly users: UsersService,
    private readonly profiles: UserProfilesService,
  ) {}

  /**
   * Creates a pending application for the authenticated account.
   *
   * @param userId - Authenticated applicant.
   * @param dto - Motivation text.
   * @returns The new pending application with the applicant summary.
   * @throws ForbiddenException when the account has not verified its email.
   * @throws ConflictException when the caller is already a creator or already
   * has a pending application.
   */
  async apply(
    userId: string,
    dto: CreateCreatorRequestDto,
  ): Promise<CreatorRequestView> {
    const user = await this.users.getById(userId);

    if (user.emailVerifiedAt === null) {
      throw new ForbiddenException({
        code: AUTH_ERRORS.emailNotVerified,
        message:
          'Verify your email before applying to become a content creator.',
      });
    }

    if (user.isContentCreator) {
      throw new ConflictException({
        code: CREATOR_REQUEST_ERRORS.alreadyContentCreator,
        message: 'This account is already a content creator.',
      });
    }

    if (await this.requests.existsBy({ userId, status: 'pending' })) {
      throw pendingConflict();
    }

    let request: CreatorRequest;
    try {
      request = await this.requests.save(
        this.requests.create({
          userId,
          status: 'pending',
          motivation: dto.motivation,
        }),
      );
    } catch (error) {
      // Two concurrent submissions race past the pre-check; the partial unique
      // index is the final authority.
      if (uniqueViolationConstraint(error) === PENDING_CREATOR_REQUEST_INDEX) {
        throw pendingConflict();
      }
      throw error;
    }

    const profile = await this.profiles.findByUserId(userId);
    return toCreatorRequestView(request, user, profile);
  }

  /**
   * Removes pending applications when an account is deleted.
   *
   * Reviewed rows are kept as history so a restore still explains how the
   * capability was granted or refused; only an undecided request is ephemeral.
   *
   * @param userId - Account being soft-deleted.
   */
  async purgePendingForUser(userId: string): Promise<void> {
    await this.requests.delete({ userId, status: 'pending' });
  }

  /**
   * Returns the caller's latest application, including rejected history.
   *
   * @param userId - Authenticated applicant.
   * @returns The latest application, or `null` when the account never applied.
   */
  async latestForUser(userId: string): Promise<CreatorRequestView | null> {
    const request = await this.requests.findOne({
      where: { userId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    if (!request) {
      return null;
    }

    const user = await this.users.findById(userId);
    if (!user) {
      return null;
    }

    const profile = await this.profiles.findByUserId(userId);
    return toCreatorRequestView(request, user, profile);
  }
}

/** Builds the canonical duplicate-pending conflict. */
function pendingConflict(): ConflictException {
  return new ConflictException({
    code: CREATOR_REQUEST_ERRORS.requestPending,
    message: 'A creator request is already pending for this account.',
  });
}
