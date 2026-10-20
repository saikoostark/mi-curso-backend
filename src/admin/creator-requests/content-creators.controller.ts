import {
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiStandardErrors } from '../../common/http/api-standard-errors.decorator.js';
import { MessageResponseDto } from '../../common/http/message-response.dto.js';
import { CurrentUser } from '../../identity/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../identity/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../identity/guards/jwt-auth.guard.js';
import { AdminCreatorRequestsService } from './admin-creator-requests.service.js';
import { CanReviewCreatorRequests } from './creator-requests.guards.js';

/**
 * Content-creator capability management (the `/users` sub-resource).
 *
 * Kept separate from the generic user controller because this is the only
 * supported write path for `isContentCreator`; `PATCH /users/:id` never accepts
 * it. The same `creator_requests:review` capability guards this action.
 */
@ApiTags('Creator requests')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@Controller('users')
@UseGuards(JwtAuthGuard)
export class ContentCreatorsController {
  constructor(private readonly requests: AdminCreatorRequestsService) {}

  /**
   * `DELETE /users/:id/content-creator` — revokes the creator capability.
   */
  @Delete(':id/content-creator')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Revoke the content-creator capability',
    description: 'Idempotent; reviewed creator-request history is preserved.',
  })
  @ApiOkResponse({ type: MessageResponseDto })
  @UseGuards(CanReviewCreatorRequests)
  revoke(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ message: string }> {
    return this.requests.revoke(actor, id);
  }
}
