import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { SelectQueryBuilder } from 'typeorm';
import { UserProfile } from '../identity/users/user-profile.entity.js';
import { User } from '../identity/users/user.entity.js';
import type { CourseStatus, CourseVisibility } from './course.entity.js';
import { Course } from './course.entity.js';
import type {
  CourseCatalogView,
  CourseView,
  CourseViewRow,
} from './course.view.js';
import { toCourseViewFromRow } from './course.view.js';
import { CourseCatalog } from './catalogs/course-catalog.entity.js';
import { Catalog } from './catalogs/catalog.entity.js';

/** Sortable course columns, restricted to a fixed safe map. */
export type CourseSortField =
  | 'createdAt'
  | 'updatedAt'
  | 'publishedAt'
  | 'title'
  | 'priceCents'
  | 'enrollmentCount'
  | 'rating'
  | 'durationSeconds';

/** Sort direction. */
export type CourseSortOrder = 'asc' | 'desc';

/** Filters and paging for a course list. */
export interface CourseListOptions {
  offset: number;
  limit: number;
  status?: CourseStatus | 'all';
  visibility?: CourseVisibility;
  ownerId?: string;
  catalogId?: string;
  search?: string;
  sort?: CourseSortField;
  order?: CourseSortOrder;
}

/** One page of course views plus the total count. */
export interface CoursePage {
  items: CourseView[];
  total: number;
}

/** Filters and paging for the public course discovery list. */
export interface PublicCourseListOptions {
  offset: number;
  limit: number;
  /** Single catalog (legacy links); treated as one entry in `catalogIds`. */
  catalogId?: string;
  /** Catalog nodes; each includes all of its descendants. */
  catalogIds?: string[];
  search?: string;
  minPriceCents?: number;
  maxPriceCents?: number;
  minDurationSeconds?: number;
  maxDurationSeconds?: number;
  minRating?: number;
  sort?: CourseSortField;
  order?: CourseSortOrder;
}

/** Raw catalog row joined to its course. */
interface CourseCatalogRow {
  courseId: string;
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
}

/** SQL column for each sortable field. */
const SORT_COLUMNS: Record<CourseSortField, string> = {
  createdAt: 'course.createdAt',
  updatedAt: 'course.updatedAt',
  publishedAt: 'course.publishedAt',
  title: 'course.title',
  priceCents: 'course.priceCents',
  enrollmentCount: 'course.enrollmentCount',
  durationSeconds: 'course.durationSeconds',
  rating:
    '(SELECT COALESCE(AVG(rating_sort.rating), 0) FROM "course_ratings" rating_sort' +
    ' WHERE rating_sort."courseId" = course.id)',
};

/**
 * Read side for courses.
 *
 * One joined projection supplies the course and its owner summary, and a
 * second query loads catalog attachments for the whole page. This avoids an
 * owner/catalog query per row while keeping `passwordHash` out of every select.
 */
@Injectable()
export class CoursesReadService {
  constructor(
    @InjectRepository(Course)
    private readonly courses: Repository<Course>,
    @InjectRepository(CourseCatalog)
    private readonly links: Repository<CourseCatalog>,
  ) {}

  /**
   * Reads one active course.
   *
   * @param id - Course id.
   * @returns The course view, or `null` when no active course exists.
   */
  async detail(id: string): Promise<CourseView | null> {
    const row = await this.readQuery()
      .andWhere('course.id = :id', { id })
      .getRawOne<CourseViewRow>();
    if (!row) {
      return null;
    }

    const catalogs = await this.catalogsForCourses([row.id]);
    return toCourseViewFromRow(row, catalogs.get(row.id) ?? []);
  }

  /**
   * Lists courses with filters and deterministic ordering.
   *
   * @param options - Filters, sort and offset pagination.
   * @returns The page rows and total matching count.
   */
  async list(options: CourseListOptions): Promise<CoursePage> {
    const order = options.order ?? 'desc';
    const sort = options.sort ?? 'createdAt';
    const query = this.applyFilters(this.readQuery(), options)
      .orderBy(SORT_COLUMNS[sort], order.toUpperCase() as 'ASC' | 'DESC')
      .addOrderBy('course.id', 'DESC')
      .offset(options.offset)
      .limit(options.limit);

    const [rows, total] = await Promise.all([
      query.getRawMany<CourseViewRow>(),
      this.applyFilters(this.readQuery(), options).getCount(),
    ]);

    const catalogs = await this.catalogsForCourses(rows.map((row) => row.id));

    return {
      items: rows.map((row) =>
        toCourseViewFromRow(row, catalogs.get(row.id) ?? []),
      ),
      total,
    };
  }

  /**
   * Lists published, public courses for anonymous discovery.
   *
   * Unlike the owner/admin lists, the status and visibility are hard-wired to
   * `published` + `public`, and a `catalogId` filter includes every descendant
   * node so browsing a parent category surfaces its children's courses too.
   *
   * @param options - Filters, sort and offset pagination.
   * @returns The page rows and total matching count.
   */
  async listPublic(options: PublicCourseListOptions): Promise<CoursePage> {
    const order = options.order ?? 'desc';
    const sort = options.sort ?? 'publishedAt';
    const query = this.applyPublicFilters(this.readQuery(), options)
      .orderBy(SORT_COLUMNS[sort], order.toUpperCase() as 'ASC' | 'DESC')
      .addOrderBy('course.id', 'DESC')
      .offset(options.offset)
      .limit(options.limit);

    const [rows, total] = await Promise.all([
      query.getRawMany<CourseViewRow>(),
      this.applyPublicFilters(this.readQuery(), options).getCount(),
    ]);

    const catalogs = await this.catalogsForCourses(rows.map((row) => row.id));

    return {
      items: rows.map((row) =>
        toCourseViewFromRow(row, catalogs.get(row.id) ?? []),
      ),
      total,
    };
  }

  /**
   * Applies the fixed public-discovery filters to a shared projection.
   *
   * @param query - Base query.
   * @param options - Public list options.
   * @returns The same query, for chaining.
   */
  private applyPublicFilters(
    query: SelectQueryBuilder<Course>,
    options: PublicCourseListOptions,
  ): SelectQueryBuilder<Course> {
    query
      .andWhere("course.status = 'published'")
      .andWhere("course.visibility = 'public'");

    const catalogIds = uniqueCatalogIds(options);
    if (catalogIds.length > 0) {
      query.andWhere(
        'EXISTS (SELECT 1 FROM "course_catalogs" link_filter' +
          ' WHERE link_filter."courseId" = course.id' +
          ' AND link_filter."catalogId" IN (' +
          '   WITH RECURSIVE catalog_tree AS (' +
          '     SELECT id FROM catalogs WHERE id IN (:...catalogIds)' +
          '     UNION ALL' +
          '     SELECT c.id FROM catalogs c' +
          '     INNER JOIN catalog_tree t ON c."parentId" = t.id' +
          '   )' +
          '   SELECT id FROM catalog_tree' +
          ' ))',
        { catalogIds },
      );
    }

    if (options.minPriceCents !== undefined) {
      query.andWhere('course.priceCents >= :minPriceCents', {
        minPriceCents: options.minPriceCents,
      });
    }
    if (options.maxPriceCents !== undefined) {
      query.andWhere('course.priceCents <= :maxPriceCents', {
        maxPriceCents: options.maxPriceCents,
      });
    }
    if (options.minDurationSeconds !== undefined) {
      query.andWhere('course.durationSeconds >= :minDurationSeconds', {
        minDurationSeconds: options.minDurationSeconds,
      });
    }
    if (options.maxDurationSeconds !== undefined) {
      query.andWhere('course.durationSeconds <= :maxDurationSeconds', {
        maxDurationSeconds: options.maxDurationSeconds,
      });
    }
    if (options.minRating !== undefined) {
      query.andWhere(
        '(SELECT AVG(rating_filter.rating) FROM "course_ratings" rating_filter' +
          ' WHERE rating_filter."courseId" = course.id) >= :minRating',
        { minRating: options.minRating },
      );
    }

    if (options.search) {
      query.andWhere(
        `(course.title ILIKE :search ESCAPE '\\'` +
          ` OR course.slug ILIKE :search ESCAPE '\\'` +
          ` OR owner.username ILIKE :search ESCAPE '\\'` +
          ` OR owner.email ILIKE :search ESCAPE '\\')`,
        { search: `%${escapeLike(options.search)}%` },
      );
    }

    return query;
  }

  /**
   * Builds the shared joined projection.
   *
   * @returns A query selecting only public owner/profile fields.
   */
  private readQuery(): SelectQueryBuilder<Course> {
    return this.courses
      .createQueryBuilder('course')
      .leftJoin(User, 'owner', 'owner.id = course.ownerId')
      .leftJoin(UserProfile, 'profile', 'profile.userId = owner.id')
      .select('course.id', 'id')
      .addSelect('course.ownerId', 'ownerId')
      .addSelect('course.title', 'title')
      .addSelect('course.slug', 'slug')
      .addSelect('course.description', 'description')
      .addSelect('course.coverImageUrl', 'coverImageUrl')
      .addSelect('course.priceCents', 'priceCents')
      .addSelect('course.visibility', 'visibility')
      .addSelect('course.status', 'status')
      .addSelect('course.enrollmentCount', 'enrollmentCount')
      .addSelect('course.durationSeconds', 'durationSeconds')
      // Engagement aggregates computed per row. They are indexed by courseId
      // and keep the list projection a single query instead of N+1 lookups.
      .addSelect(
        '(SELECT ROUND(AVG(rating.rating)::numeric, 2) FROM "course_ratings" rating' +
          ' WHERE rating."courseId" = course.id)',
        'ratingAverage',
      )
      .addSelect(
        '(SELECT COUNT(*) FROM "course_ratings" rating' +
          ' WHERE rating."courseId" = course.id)',
        'ratingCount',
      )
      .addSelect(
        '(SELECT COUNT(*) FROM "course_comments" comment_count' +
          ' WHERE comment_count."courseId" = course.id)',
        'commentCount',
      )
      .addSelect('course.publishedAt', 'publishedAt')
      .addSelect('course.createdAt', 'createdAt')
      .addSelect('course.updatedAt', 'updatedAt')
      .addSelect('owner.username', 'ownerUsername')
      .addSelect('profile.firstName', 'ownerFirstName')
      .addSelect('profile.lastName', 'ownerLastName')
      .addSelect('profile.bio', 'ownerBio')
      .addSelect('profile.avatarUrl', 'ownerAvatarUrl')
      .where('course.deletedAt IS NULL');
  }

  /**
   * Applies the optional list filters to a shared projection.
   *
   * @param query - Base query.
   * @param options - Filters to apply.
   * @returns The same query, for chaining.
   */
  private applyFilters(
    query: SelectQueryBuilder<Course>,
    options: CourseListOptions,
  ): SelectQueryBuilder<Course> {
    if (options.status && options.status !== 'all') {
      query.andWhere('course.status = :status', { status: options.status });
    }
    if (options.visibility) {
      query.andWhere('course.visibility = :visibility', {
        visibility: options.visibility,
      });
    }
    if (options.ownerId) {
      query.andWhere('course.ownerId = :ownerId', {
        ownerId: options.ownerId,
      });
    }
    if (options.catalogId) {
      query.andWhere(
        'EXISTS (SELECT 1 FROM "course_catalogs" link_filter' +
          ' WHERE link_filter."courseId" = course.id' +
          ' AND link_filter."catalogId" = :catalogId)',
        { catalogId: options.catalogId },
      );
    }
    if (options.search) {
      query.andWhere(
        `(course.title ILIKE :search ESCAPE '\\'` +
          ` OR course.slug ILIKE :search ESCAPE '\\'` +
          ` OR owner.username ILIKE :search ESCAPE '\\'` +
          ` OR owner.email ILIKE :search ESCAPE '\\')`,
        { search: `%${escapeLike(options.search)}%` },
      );
    }

    return query;
  }

  /**
   * Loads catalog attachments for a whole page in one query.
   *
   * @param courseIds - Course ids on the page.
   * @returns Map from course id to ordered catalog views.
   */
  private async catalogsForCourses(
    courseIds: string[],
  ): Promise<Map<string, CourseCatalogView[]>> {
    const result = new Map<string, CourseCatalogView[]>();
    if (courseIds.length === 0) {
      return result;
    }

    const rows = await this.links
      .createQueryBuilder('link')
      .innerJoin(Catalog, 'catalog', 'catalog.id = link.catalogId')
      .select('link.courseId', 'courseId')
      .addSelect('catalog.id', 'id')
      .addSelect('catalog.name', 'name')
      .addSelect('catalog.slug', 'slug')
      .addSelect('catalog.parentId', 'parentId')
      .where('link.courseId IN (:...courseIds)', { courseIds })
      .orderBy('catalog.name', 'ASC')
      .addOrderBy('catalog.id', 'ASC')
      .getRawMany<CourseCatalogRow>();

    for (const row of rows) {
      const catalogs = result.get(row.courseId) ?? [];
      catalogs.push({
        id: row.id,
        name: row.name,
        slug: row.slug,
        parentId: row.parentId,
      });
      result.set(row.courseId, catalogs);
    }

    return result;
  }
}

/** Combines the legacy single catalog id with the multi-select list. */
function uniqueCatalogIds(options: PublicCourseListOptions): string[] {
  const ids = [...(options.catalogIds ?? [])];
  if (options.catalogId) {
    ids.push(options.catalogId);
  }
  return [...new Set(ids.filter(Boolean))];
}

/**
 * Escapes LIKE wildcards so user search is always a literal substring match.
 *
 * @param value - Raw search term.
 * @returns The term safely escaped for `LIKE ... ESCAPE '\'`.
 */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}
