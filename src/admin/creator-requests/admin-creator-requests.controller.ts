import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { PaginatedData } from '../../common/http/api-response.js';
import { paginated } from '../../common/http/api-response.js';
import { ApiStandardErrors } from '../../common/http/api-standard-errors.decorator.js';
import { buildPaginationMeta } from '../../common/http/pagination.js';
import type { CreatorRequestView } from '../../identity/creator-requests/creator-request.view.js';
import { CreatorRequestResponseDto } from '../../identity/creator-requests/dto/creator-request-response.dto.js';
import { CurrentUser } from '../../identity/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../../identity/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../../identity/guards/jwt-auth.guard.js';
import { AdminCreatorRequestsService } from './admin-creator-requests.service.js';
import {
  CanReadCreatorRequests,
  CanReviewCreatorRequests,
} from './creator-requests.guards.js';
import { CreatorRequestListResponseDto } from './dto/creator-request-list-response.dto.js';
import { ListCreatorRequestsQueryDto } from './dto/list-creator-requests-query.dto.js';
import { RejectCreatorRequestDto } from './dto/review-creator-request.dto.js';

/**
 * Admin creator-request review (`/creator-requests`).
 *
 * `JwtAuthGuard` authenticates the caller; `CanReadCreatorRequests` opens the
 * queue and `CanReviewCreatorRequests` guards decisions. Revoking an existing
 * creator flag lives on `/users/:id/content-creator` but uses the same review
 * capability.
 */
@ApiTags('Creator requests')
@ApiBearerAuth('access-token')
@ApiStandardErrors()
@Controller('creator-requests')
@UseGuards(JwtAuthGuard)
export class AdminCreatorRequestsController {
  constructor(private readonly requests: AdminCreatorRequestsService) {}

  /**
   * `GET /creator-requests` — the review queue, pending by default.
   */
  @Get()
  @ApiOperation({
    summary: 'List creator requests',
    description:
      'Offset-paged, newest first; defaults to pending requests, `status=all` includes decided history.',
  })
  @ApiOkResponse({ type: CreatorRequestListResponseDto })
  @UseGuards(CanReadCreatorRequests)
  async list(
    @Query() query: ListCreatorRequestsQueryDto,
  ): Promise<PaginatedData<CreatorRequestView>> {
    const { items, total } = await this.requests.list({
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
      status: query.status,
      search: query.search,
    });

    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }

  /**
   * `GET /creator-requests/:id` — one request with its applicant summary.
   */
  @Get(':id')
  @ApiOperation({ summary: 'Get one creator request' })
  @ApiOkResponse({ type: CreatorRequestResponseDto })
  @UseGuards(CanReadCreatorRequests)
  detail(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<CreatorRequestView> {
    return this.requests.detail(id);
  }

  /**
   * `POST /creator-requests/:id/approve` — grants the content-creator flag.
   */
  @Post(':id/approve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve a creator request' })
  @ApiOkResponse({ type: CreatorRequestResponseDto })
  @UseGuards(CanReviewCreatorRequests)
  approve(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<CreatorRequestView> {
    return this.requests.approve(actor, id);
  }

  /**
   * `POST /creator-requests/:id/reject` — records a rejection and reason.
   */
  @Post(':id/reject')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reject a creator request' })
  @ApiOkResponse({ type: CreatorRequestResponseDto })
  @UseGuards(CanReviewCreatorRequests)
  reject(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RejectCreatorRequestDto,
  ): Promise<CreatorRequestView> {
    return this.requests.reject(actor, id, dto);
  }
}
