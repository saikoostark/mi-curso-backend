import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../../identity/decorators/current-user.decorator.js';
import { COMMON_ERROR_CODES } from '../../common/http/error-codes.js';
import { COURSE_ERRORS } from '../courses.error-codes.js';

/** Request shape after `JwtAuthGuard` has authenticated the caller. */
type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

/**
 * Requires the content-creator capability for self-service course writes.
 *
 * The flag is loaded from the database by `JwtAuthGuard` on every request, so
 * approval and revocation apply immediately. Superusers bypass the flag for
 * administrative bootstrap work, matching the rest of the authorization model.
 */
@Injectable()
export class ContentCreatorGuard implements CanActivate {
  /**
   * @param context - Execution context of the incoming request.
   * @returns `true` when the caller may create or manage own courses.
   */
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException({
        code: COMMON_ERROR_CODES.unauthorized,
        message: 'Authentication is required.',
      });
    }

    if (!user.isContentCreator && !user.isSuperuser) {
      throw new ForbiddenException({
        code: COURSE_ERRORS.contentCreatorRequired,
        message:
          'An approved content creator account is required to manage courses.',
      });
    }

    return true;
  }
}
