import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { paginated } from '../common/http/api-response.js';
import { ApiStandardErrors } from '../common/http/api-standard-errors.decorator.js';
import { buildPaginationMeta } from '../common/http/pagination.js';
import { CurrentUser } from '../identity/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../identity/guards/jwt-auth.guard.js';
import { EnrollmentListResponseDto } from './dto/enrollment-response.dto.js';
import { ListMyEnrollmentsQueryDto } from './dto/enrollment.dto.js';
import { EnrollmentsReadService } from './enrollments-read.service.js';

/**
 * Learner enrollment surface (`/enrollments`).
 *
 * Enrollment rows are created only by commerce flows; this controller exposes
 * the learner's own active enrollments for My Learning. There is no admin list
 * here — administrators read purchases under `/admin/purchases`.
 */
@ApiTags('Enrollments')
@ApiStandardErrors()
@Controller('enrollments')
export class EnrollmentsController {
  constructor(private readonly reads: EnrollmentsReadService) {}

  /**
   * Lists the caller's active enrollments, newest first.
   *
   * @param actor - Authenticated learner.
   * @param query - Paging.
   */
  @Get('mine')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'List my enrollments',
    description:
      'Active enrollments with course summaries; deleted courses stay listed with contentAvailable false.',
  })
  @ApiOkResponse({ type: EnrollmentListResponseDto })
  async mine(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListMyEnrollmentsQueryDto,
  ) {
    const { items, total } = await this.reads.listMine(actor.id, {
      offset: (query.page - 1) * query.limit,
      limit: query.limit,
    });

    return paginated(
      items,
      buildPaginationMeta(query.page, query.limit, total),
    );
  }
}
