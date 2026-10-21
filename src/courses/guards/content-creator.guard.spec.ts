import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { ContentCreatorGuard } from './content-creator.guard.js';
import { COURSE_ERRORS } from '../courses.error-codes.js';

/** Builds the minimal execution context the guard reads. */
function contextWith(
  user: Record<string, unknown> | undefined,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('ContentCreatorGuard', () => {
  const guard = new ContentCreatorGuard();

  it('fails closed when no actor is attached', () => {
    expect(() => guard.canActivate(contextWith(undefined))).toThrow(
      UnauthorizedException,
    );
  });

  it('rejects an authenticated account without the capability', () => {
    expect(() =>
      guard.canActivate(
        contextWith({ id: 'u1', isContentCreator: false, isSuperuser: false }),
      ),
    ).toThrow(ForbiddenException);

    try {
      guard.canActivate(
        contextWith({ id: 'u1', isContentCreator: false, isSuperuser: false }),
      );
    } catch (error) {
      expect(error).toMatchObject({
        response: { code: COURSE_ERRORS.contentCreatorRequired },
      });
    }
  });

  it('accepts content creators and superusers', () => {
    expect(
      guard.canActivate(
        contextWith({ id: 'u1', isContentCreator: true, isSuperuser: false }),
      ),
    ).toBe(true);
    expect(
      guard.canActivate(
        contextWith({ id: 'u2', isContentCreator: false, isSuperuser: true }),
      ),
    ).toBe(true);
  });
});
