import { applyDecorators } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiErrorResponseDto } from './api-error.dto.js';

/**
 * Documents the error statuses the API can return.
 *
 * Applied at controller level so every operation inherits the common error
 * schema; operation-specific errors keep their own decorators.
 *
 * All statuses share `ApiErrorResponseDto`, and Swagger UI would otherwise
 * synthesize the *same* example for every one of them from the schema's
 * field-level `example`s. Each response therefore carries an explicit,
 * status-accurate example taken from the real throw sites (filter fallbacks,
 * `JwtAuthGuard`, `AttributeGuard`, rate limiter, restore conflict).
 */
export function ApiStandardErrors(): ClassDecorator & MethodDecorator {
  return applyDecorators(
    ApiBadRequestResponse({
      type: ApiErrorResponseDto,
      description: 'Validation failed or the request is malformed.',
      example: error('validation_failed', 'Validation failed.', {
        details: [
          { field: 'email', message: 'email must be a valid email address' },
        ],
      }),
    }),
    ApiUnauthorizedResponse({
      type: ApiErrorResponseDto,
      description: 'Authentication is missing or the token is invalid.',
      example: error('invalid_token', 'Invalid or expired token.'),
    }),
    ApiForbiddenResponse({
      type: ApiErrorResponseDto,
      description: 'The caller lacks the required capability.',
      example: error(
        'insufficient_attributes',
        'You do not have the required attributes.',
        { meta: { required: ['users:read'] } },
      ),
    }),
    ApiNotFoundResponse({
      type: ApiErrorResponseDto,
      description: 'The requested resource does not exist.',
      example: error('user_not_found', 'User not found.'),
    }),
    ApiConflictResponse({
      type: ApiErrorResponseDto,
      description: 'The change conflicts with existing data.',
      example: error(
        'restore_conflict',
        'The stored email/username now belong to another account; provide replacements.',
        { meta: { conflicts: ['email'] } },
      ),
    }),
    ApiTooManyRequestsResponse({
      type: ApiErrorResponseDto,
      description: 'A rate limit was exceeded.',
      example: error('rate_limited', 'Too many attempts. Try again later.'),
    }),
    ApiInternalServerErrorResponse({
      type: ApiErrorResponseDto,
      description: 'An unexpected server error occurred.',
      example: error('internal_error', 'Internal server error.'),
    }),
  ) as ClassDecorator & MethodDecorator;
}

/**
 * Builds one documented error envelope.
 *
 * @param code - Real error code emitted for this status.
 * @param message - Human-readable message from the actual throw site.
 * @param extra - Optional `details`/`meta` payload.
 * @returns The response example object.
 */
function error(
  code: string,
  message: string,
  extra: {
    details?: Array<{ field: string; message: string }>;
    meta?: Record<string, unknown>;
  } = {},
): { success: false; error: Record<string, unknown> } {
  return {
    success: false,
    error: { code, message, ...extra },
  };
}
