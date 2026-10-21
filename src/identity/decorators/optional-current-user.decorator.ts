import { createParamDecorator } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from './current-user.decorator.js';

/**
 * Injects the caller when authentication is optional.
 *
 * Unlike `@CurrentUser()`, this decorator never throws: routes guarded by
 * `OptionalJwtAuthGuard` use it to add owner visibility to an otherwise public
 * resource without turning missing credentials into a 401.
 */
export const OptionalCurrentUser = createParamDecorator(
  (
    _data: unknown,
    context: ExecutionContext,
  ): AuthenticatedUser | undefined => {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();
    return request.user;
  },
);
