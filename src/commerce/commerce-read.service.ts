import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Course } from '../courses/course.entity.js';
import { User } from '../identity/users/user.entity.js';
import { Purchase } from './purchase.entity.js';
import type { PurchaseStatus } from './purchase.entity.js';
import type { PurchaseView } from './purchase.view.js';
import { purchaseViewFromEntity } from './purchase.view.js';

/** A page of purchase rows. */
export interface PurchasePage {
  items: PurchaseView[];
  total: number;
}

/** Filters for the administrative purchase list. */
export interface ListPurchasesOptions {
  offset: number;
  limit: number;
  status?: PurchaseStatus;
  search?: string;
  sort?: 'createdAt' | 'amount';
  order?: 'asc' | 'desc';
}

/**
 * Purchase read projections.
 *
 * Learners list their own history; admins list everything with buyer and
 * course columns. Course titles are joined live (titles can change after a
 * purchase; history rows never rewrite them).
 */
@Injectable()
export class CommerceReadService {
  constructor(
    @InjectRepository(Purchase)
    private readonly purchases: Repository<Purchase>,
  ) {}

  /**
   * Lists one learner's purchases, newest first.
   *
   * @param buyerId - The learner.
   * @param options - Offset paging window.
   */
  async listMine(
    buyerId: string,
    options: { offset: number; limit: number },
  ): Promise<PurchasePage> {
    const query = this.baseQuery()
      .where('purchase.buyerId = :buyerId', { buyerId })
      .orderBy('purchase.createdAt', 'DESC')
      .addOrderBy('purchase.id', 'DESC')
      .offset(options.offset)
      .limit(options.limit);

    const [rawResult, total] = await Promise.all([
      query.getRawAndEntities(),
      query.getCount(),
    ]);

    return {
      items: rawResult.entities.map((entity, index) =>
        purchaseViewFromEntity(entity, {
          courseTitle: String(rawResult.raw[index]?.courseTitle ?? ''),
        }),
      ),
      total,
    };
  }

  /**
   * Lists purchases across the platform (administrative surface).
   *
   * @param options - Paging, status filter, search and whitelisted sorting.
   */
  async listAll(options: ListPurchasesOptions): Promise<PurchasePage> {
    const query = this.baseQuery()
      .leftJoin(User, 'buyer', 'buyer.id = purchase.buyerId')
      .addSelect('buyer.username', 'buyerUsername')
      .addSelect('buyer.email', 'buyerEmail');

    if (options.status) {
      query.andWhere('purchase.status = :status', { status: options.status });
    }
    if (options.search) {
      const escaped = options.search.replace(/[\\%_]/g, (c) => `\\${c}`);
      query.andWhere(
        `(course.title ILIKE :term ESCAPE '\\' OR buyer.email ILIKE :term ESCAPE '\\' OR buyer.username ILIKE :term ESCAPE '\\')`,
        { term: `%${escaped}%` },
      );
    }

    const sortColumn =
      options.sort === 'amount' ? 'purchase.amountCents' : 'purchase.createdAt';
    const direction = (options.order ?? 'desc').toUpperCase() as 'ASC' | 'DESC';
    query
      .orderBy(sortColumn, direction)
      .addOrderBy('purchase.id', direction)
      .offset(options.offset)
      .limit(options.limit);

    const [rawResult, total] = await Promise.all([
      query.getRawAndEntities(),
      query.getCount(),
    ]);

    return {
      items: rawResult.entities.map((entity, index) =>
        purchaseViewFromEntity(entity, {
          courseTitle: String(rawResult.raw[index]?.courseTitle ?? ''),
          buyerUsername: String(rawResult.raw[index]?.buyerUsername ?? ''),
          buyerEmail: String(rawResult.raw[index]?.buyerEmail ?? ''),
        }),
      ),
      total,
    };
  }

  /** Base builder joining the purchase rows with their course. */
  private baseQuery() {
    return this.purchases
      .createQueryBuilder('purchase')
      .innerJoin(Course, 'course', 'course.id = purchase.courseId')
      .addSelect('course.title', 'courseTitle');
  }
}
