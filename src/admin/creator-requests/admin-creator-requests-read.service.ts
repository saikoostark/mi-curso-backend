import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { SelectQueryBuilder } from 'typeorm';
import { Repository } from 'typeorm';
import { CreatorRequest } from '../../identity/creator-requests/creator-request.entity.js';
import type { CreatorRequestStatus } from '../../identity/creator-requests/creator-request.entity.js';
import type { CreatorRequestViewRow } from '../../identity/creator-requests/creator-request.view.js';
import { toCreatorRequestViewFromRow } from '../../identity/creator-requests/creator-request.view.js';
import type { CreatorRequestView } from '../../identity/creator-requests/creator-request.view.js';
import { UserProfile } from '../../identity/users/user-profile.entity.js';
import { User } from '../../identity/users/user.entity.js';

/** One page of creator requests plus the total count. */
export interface AdminCreatorRequestPage {
  items: CreatorRequestView[];
  total: number;
}

/** Status filter; `all` includes decided history. */
export type CreatorRequestStatusFilter = CreatorRequestStatus | 'all';

/** Offset paging plus the optional admin filters. */
export interface AdminCreatorRequestListOptions {
  offset: number;
  limit: number;
  /** Request state; defaults to the pending review queue. */
  status?: CreatorRequestStatusFilter;
  /** Case-insensitive partial match on the applicant's identifiers/names. */
  search?: string;
}

/**
 * Read model for the admin creator-request queue.
 *
 * The projection joins the request, its applicant and the applicant's profile
 * in one query. Newest applications come first, with the id tie-breaker so
 * offset pagination is stable when timestamps tie.
 */
@Injectable()
export class AdminCreatorRequestsReadService {
  constructor(
    @InjectRepository(CreatorRequest)
    private readonly requests: Repository<CreatorRequest>,
  ) {}

  /**
   * Lists creator requests with optional status and applicant filters.
   *
   * @param options - Paging and filters.
   * @returns The page of views and the total number of matches.
   */
  async list(
    options: AdminCreatorRequestListOptions,
  ): Promise<AdminCreatorRequestPage> {
    const [rows, total] = await Promise.all([
      this.applyFilters(this.readQuery(), options)
        .orderBy('request.createdAt', 'DESC')
        .addOrderBy('request.id', 'DESC')
        .offset(options.offset)
        .limit(options.limit)
        .getRawMany<CreatorRequestViewRow>(),
      this.applyFilters(this.readQuery(), options).getCount(),
    ]);

    return { items: rows.map(toCreatorRequestViewFromRow), total };
  }

  /**
   * Loads one creator request with its applicant summary.
   *
   * @param id - Creator-request id.
   * @returns The view or `null` when no such request exists.
   */
  async detail(id: string): Promise<CreatorRequestView | null> {
    const row = await this.readQuery()
      .andWhere('request.id = :id', { id })
      .getRawOne<CreatorRequestViewRow>();

    return row ? toCreatorRequestViewFromRow(row) : null;
  }

  /**
   * Applies status and applicant search filters to the shared projection.
   *
   * @param query - Base query.
   * @param options - Filters to apply.
   * @returns The same query builder, for chaining.
   */
  private applyFilters(
    query: SelectQueryBuilder<CreatorRequest>,
    options: Pick<AdminCreatorRequestListOptions, 'status' | 'search'>,
  ): SelectQueryBuilder<CreatorRequest> {
    const status = options.status ?? 'pending';
    if (status !== 'all') {
      query.andWhere('request.status = :status', { status });
    }

    if (options.search) {
      query.andWhere(
        `(user.email ILIKE :search ESCAPE '\\'` +
          ` OR user.username ILIKE :search ESCAPE '\\'` +
          ` OR profile.firstName ILIKE :search ESCAPE '\\'` +
          ` OR profile.lastName ILIKE :search ESCAPE '\\')`,
        { search: `%${escapeLike(options.search)}%` },
      );
    }

    return query;
  }

  /** Builds the shared request + applicant + profile projection. */
  private readQuery() {
    return this.requests
      .createQueryBuilder('request')
      .innerJoin(User, 'user', 'user.id = request.userId')
      .leftJoin(UserProfile, 'profile', 'profile.userId = request.userId')
      .select('request.id', 'id')
      .addSelect('request.userId', 'userId')
      .addSelect('request.status', 'status')
      .addSelect('request.motivation', 'motivation')
      .addSelect('request.rejectionReason', 'rejectionReason')
      .addSelect('request.reviewedByUserId', 'reviewedByUserId')
      .addSelect('request.reviewedAt', 'reviewedAt')
      .addSelect('request.createdAt', 'createdAt')
      .addSelect('request.updatedAt', 'updatedAt')
      .addSelect('user.email', 'email')
      .addSelect('user.username', 'username')
      .addSelect('user.isContentCreator', 'isContentCreator')
      .addSelect('profile.firstName', 'firstName')
      .addSelect('profile.lastName', 'lastName');
  }
}

/**
 * Escapes LIKE wildcards so the search term matches literally.
 *
 * @param value - Raw search term.
 * @returns The term with `\`, `%` and `_` escaped for `LIKE ... ESCAPE '\'`.
 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
