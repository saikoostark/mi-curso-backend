import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/http/pagination.js';
import type { CreatorRequestStatusFilter } from '../admin-creator-requests-read.service.js';

/** Trims the search term and drops a blank one. */
const normalizeSearch = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') {
    return value;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

/**
 * Query parameters for `GET /creator-requests`.
 *
 * The default is the pending review queue; `all` includes decided history.
 * Search matches the applicant's email, username, first or last name.
 */
export class ListCreatorRequestsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: ['pending', 'approved', 'rejected', 'all'],
    default: 'pending',
    description:
      'Request state to include; defaults to the pending review queue.',
  })
  @IsOptional()
  @IsIn(['pending', 'approved', 'rejected', 'all'])
  status?: CreatorRequestStatusFilter;

  @ApiPropertyOptional({
    description:
      'Case-insensitive partial match on applicant email, username, first or last name.',
    maxLength: 100,
  })
  @Transform(normalizeSearch)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
