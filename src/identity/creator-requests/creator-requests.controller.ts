import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiStandardErrors } from '../../common/http/api-standard-errors.decorator.js';
import { CurrentUser } from '../decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';
import { CreatorRequestsService } from './creator-requests.service.js';
import type { CreatorRequestView } from './creator-request.view.js';
import { CreateCreatorRequestDto } from './dto/create-creator-request.dto.js';
import {
  CreatorRequestMeResponseDto,
  CreatorRequestResponseDto,
} from './dto/creator-request-response.dto.js';

/**
 * Content-creator onboarding for the authenticated account.
 *
 * A verified user can apply once at a time and inspect the latest decision.
 * Approval and rejection are admin-only (`/creator-requests` under the admin
 * surface); this controller never grants the capability itself.
 */
@ApiTags('Creator requests')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@Controller('auth/creator-request')
@UseGuards(JwtAuthGuard)
export class CreatorRequestsController {
  constructor(private readonly requests: CreatorRequestsService) {}

  /**
   * `POST /auth/creator-request` — applies for the content-creator capability.
   */
  @Post()
  @ApiOperation({
    summary: 'Apply to become a content creator',
    description:
      'A verified account may have one pending application at a time.',
  })
  @ApiCreatedResponse({ type: CreatorRequestResponseDto })
  apply(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCreatorRequestDto,
  ): Promise<CreatorRequestView> {
    return this.requests.apply(user.id, dto);
  }

  /**
   * `GET /auth/creator-request` — the caller's latest application and decision.
   */
  @Get()
  @ApiOperation({
    summary: 'Read the latest creator request',
    description:
      'Returns `null` when the account has never applied; rejected history stays visible.',
  })
  @ApiOkResponse({ type: CreatorRequestMeResponseDto })
  async mine(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ request: CreatorRequestView | null }> {
    return { request: await this.requests.latestForUser(user.id) };
  }
}
