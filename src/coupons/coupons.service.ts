import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { EntityManager } from 'typeorm';
import { Course } from '../courses/course.entity.js';
import { CoursesService } from '../courses/courses.service.js';
import { uniqueViolationConstraint } from '../database/unique-violation.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';
import { Coupon } from './coupon.entity.js';
import type { CouponType } from './coupon.entity.js';
import { CouponRedemption } from './coupon-redemption.entity.js';
import type {
  CouponValidationView,
  CouponView,
} from './coupon.view.js';
import { toCouponView } from './coupon.view.js';
import { COUPON_ERRORS } from './coupons.error-codes.js';

/** Unique index translating duplicate codes into the domain conflict. */
const COUPON_CODE_INDEX = 'uq_coupons_course_code';

/** Fields accepted when creating a coupon. */
export interface CreateCouponInput {
  code: string;
  title: string;
  type: CouponType;
  value: number;
  active?: boolean;
  startsAt?: string | null;
  expiresAt?: string | null;
  maxRedemptions?: number | null;
}

/** Mutable coupon fields; `undefined` leaves a field untouched. */
export interface UpdateCouponInput {
  code?: string;
  title?: string;
  type?: CouponType;
  value?: number;
  active?: boolean;
  startsAt?: string | null;
  expiresAt?: string | null;
  maxRedemptions?: number | null;
}

/** Filters and paging for the administrative coupon list. */
export interface AdminCouponListOptions {
  offset: number;
  limit: number;
  courseId?: string;
  search?: string;
  active?: boolean;
}

/** One page of coupons plus the total. */
export interface CouponPage {
  items: CouponView[];
  total: number;
}

/**
 * Course coupon management and checkout redemptions.
 *
 * Owners manage coupons for their own courses through the course routes; staff
 * with the `coupons:*` attributes manage any course through `/admin/coupons`.
 * Checkout calls `resolveForPurchase` inside the commerce transaction, which
 * locks the coupon row so concurrent uses cannot exceed `maxRedemptions`.
 */
@Injectable()
export class CouponsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly courses: CoursesService,
    @InjectRepository(Coupon)
    private readonly coupons: Repository<Coupon>,
    @InjectRepository(CouponRedemption)
    private readonly redemptions: Repository<CouponRedemption>,
  ) {}

  /**
   * Lists one course's coupons for its owner.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   */
  async listForOwner(
    actor: AuthenticatedUser,
    courseId: string,
  ): Promise<CouponView[]> {
    await this.courses.assertCanManage(actor, courseId);
    const rows = await this.coupons.find({
      where: { courseId },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return rows.map((coupon) => toCouponView(coupon));
  }

  /**
   * Creates a coupon on a course owned by the caller.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param input - Coupon fields.
   */
  async createForOwner(
    actor: AuthenticatedUser,
    courseId: string,
    input: CreateCouponInput,
  ): Promise<CouponView> {
    await this.courses.assertCanManage(actor, courseId);
    return this.create(actor.id, courseId, input);
  }

  /**
   * Updates a coupon on a course owned by the caller.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param couponId - Coupon id.
   * @param input - Fields to change.
   */
  async updateForOwner(
    actor: AuthenticatedUser,
    courseId: string,
    couponId: string,
    input: UpdateCouponInput,
  ): Promise<CouponView> {
    await this.courses.assertCanManage(actor, courseId);
    return this.update(courseId, couponId, input);
  }

  /**
   * Deletes a coupon on a course owned by the caller.
   *
   * @param actor - Course owner or superuser.
   * @param courseId - Course id.
   * @param couponId - Coupon id.
   */
  async removeForOwner(
    actor: AuthenticatedUser,
    courseId: string,
    couponId: string,
  ): Promise<void> {
    await this.courses.assertCanManage(actor, courseId);
    await this.remove(courseId, couponId);
  }

  /**
   * Administrative coupon list across every course.
   *
   * @param options - Filters and paging.
   */
  async listAdmin(options: AdminCouponListOptions): Promise<CouponPage> {
    const query = this.coupons
      .createQueryBuilder('coupon')
      .innerJoin(Course, 'course', 'course.id = coupon.courseId')
      .addSelect('course.title', 'courseTitle');

    if (options.courseId) {
      query.andWhere('coupon.courseId = :courseId', {
        courseId: options.courseId,
      });
    }
    if (options.active !== undefined) {
      query.andWhere('coupon.active = :active', { active: options.active });
    }
    if (options.search) {
      query.andWhere(
        '(coupon.code ILIKE :search' +
          ' OR coupon.title ILIKE :search' +
          ' OR course.title ILIKE :search)',
        { search: `%${escapeLike(options.search)}%` },
      );
    }

    const total = await query.clone().getCount();
    const { raw, entities } = await query
      .orderBy('coupon.createdAt', 'DESC')
      .addOrderBy('coupon.id', 'DESC')
      .offset(options.offset)
      .limit(options.limit)
      .getRawAndEntities();

    return {
      items: entities.map((coupon, index) =>
        toCouponView(coupon, String(raw[index]?.courseTitle ?? '')),
      ),
      total,
    };
  }

  /**
   * Creates a coupon on any course through the administrative surface.
   *
   * @param actor - Admin caller (the creator recorded on the row).
   * @param courseId - Target course id.
   * @param input - Coupon fields.
   */
  async createAdmin(
    actor: AuthenticatedUser,
    courseId: string,
    input: CreateCouponInput,
  ): Promise<CouponView> {
    return this.create(actor.id, courseId, input);
  }

  /**
   * Administrative update of any coupon.
   *
   * @param couponId - Coupon id.
   * @param input - Fields to change.
   */
  async updateAdmin(
    couponId: string,
    input: UpdateCouponInput,
  ): Promise<CouponView> {
    const coupon = await this.coupons.findOne({ where: { id: couponId } });
    if (!coupon) {
      throw couponNotFound();
    }
    return this.update(coupon.courseId, couponId, input);
  }

  /**
   * Administrative deletion of any coupon.
   *
   * @param couponId - Coupon id.
   */
  async removeAdmin(couponId: string): Promise<void> {
    const coupon = await this.coupons.findOne({ where: { id: couponId } });
    if (!coupon) {
      throw couponNotFound();
    }
    await this.remove(coupon.courseId, couponId);
  }

  /**
   * Previews a coupon against the course price without consuming it.
   *
   * @param actor - Authenticated buyer.
   * @param courseId - Course id.
   * @param code - Coupon code.
   */
  async preview(
    actor: AuthenticatedUser,
    courseId: string,
    code: string,
  ): Promise<CouponValidationView> {
    const course = await this.courses.findVisible(actor, courseId);
    const coupon = await this.coupons.findOne({
      where: { courseId, code: normalizeCode(code) },
    });
    if (!coupon) {
      throw couponNotFound();
    }
    assertCouponUsable(coupon);
    const alreadyUsed = await this.redemptions.existsBy({
      couponId: coupon.id,
      userId: actor.id,
    });
    if (alreadyUsed) {
      throw new ConflictException({
        code: COUPON_ERRORS.couponAlreadyUsed,
        message: 'You have already used this coupon.',
      });
    }

    const price = BigInt(course.priceCents);
    const discount = this.discountFor(coupon, price);
    return {
      couponId: coupon.id,
      code: coupon.code,
      title: coupon.title,
      priceCents: course.priceCents,
      discountCents: Number(discount),
      finalPriceCents: Number(price - discount),
    };
  }

  /**
   * Locks and validates a coupon inside the checkout transaction.
   *
   * @param manager - Checkout transaction manager.
   * @param courseId - Course id.
   * @param code - Coupon code from the buyer.
   * @param userId - Buyer id.
   * @returns The locked coupon.
   */
  async resolveForPurchase(
    manager: EntityManager,
    courseId: string,
    code: string,
    userId: string,
  ): Promise<Coupon> {
    const coupon = await manager.getRepository(Coupon).findOne({
      where: { courseId, code: normalizeCode(code) },
      lock: { mode: 'pessimistic_write' },
    });
    if (!coupon) {
      throw couponNotFound();
    }
    assertCouponUsable(coupon);

    const used = await manager.getRepository(CouponRedemption).existsBy({
      couponId: coupon.id,
      userId,
    });
    if (used) {
      throw new ConflictException({
        code: COUPON_ERRORS.couponAlreadyUsed,
        message: 'You have already used this coupon.',
      });
    }

    return coupon;
  }

  /**
   * Computes the discount for a course price.
   *
   * @param coupon - Coupon row.
   * @param priceCents - Course price in cents.
   * @returns Discount in cents, capped at the price.
   */
  discountFor(coupon: Coupon, priceCents: bigint): bigint {
    if (priceCents <= 0n) {
      return 0n;
    }
    const raw =
      coupon.type === 'percent'
        ? (priceCents * BigInt(coupon.value)) / 100n
        : BigInt(coupon.value);
    return raw > priceCents ? priceCents : raw;
  }

  /**
   * Records a successful redemption and advances the usage counter.
   *
   * @param manager - Checkout transaction manager.
   * @param coupon - Locked coupon.
   * @param userId - Buyer id.
   * @param courseId - Course id.
   * @param purchaseId - Purchase row id.
   * @param discountCents - Applied discount in cents.
   */
  async recordRedemption(
    manager: EntityManager,
    coupon: Coupon,
    userId: string,
    courseId: string,
    purchaseId: string,
    discountCents: bigint,
  ): Promise<void> {
    await manager.getRepository(CouponRedemption).insert({
      couponId: coupon.id,
      courseId,
      userId,
      purchaseId,
      discountCents: discountCents.toString(),
    });
    coupon.redemptionCount += 1;
    await manager.getRepository(Coupon).save(coupon);
  }

  /**
   * Releases a redemption when its purchase is refunded.
   *
   * @param manager - Refund transaction manager.
   * @param purchaseId - Refunded purchase id.
   */
  async releaseRedemption(
    manager: EntityManager,
    purchaseId: string,
  ): Promise<void> {
    const redemption = await manager
      .getRepository(CouponRedemption)
      .findOne({ where: { purchaseId } });
    if (!redemption) {
      return;
    }
    await manager.getRepository(CouponRedemption).delete({
      id: redemption.id,
    });

    const coupon = await manager.getRepository(Coupon).findOne({
      where: { id: redemption.couponId },
      lock: { mode: 'pessimistic_write' },
    });
    if (coupon && coupon.redemptionCount > 0) {
      coupon.redemptionCount -= 1;
      await manager.getRepository(Coupon).save(coupon);
    }
  }

  /** Creates a coupon after validating its type/value/date combination. */
  private async create(
    createdById: string,
    courseId: string,
    input: CreateCouponInput,
  ): Promise<CouponView> {
    assertValidCombination(
      input.type,
      input.value,
      input.startsAt ?? null,
      input.expiresAt ?? null,
    );

    try {
      const saved = await this.coupons.save(
        this.coupons.create({
          courseId,
          createdById,
          code: normalizeCode(input.code),
          title: input.title,
          type: input.type,
          value: input.value,
          active: input.active ?? true,
          startsAt: parseDate(input.startsAt),
          expiresAt: parseDate(input.expiresAt),
          maxRedemptions: input.maxRedemptions ?? null,
          redemptionCount: 0,
        }),
      );
      return toCouponView(saved);
    } catch (error) {
      throw translateUniqueCode(error);
    }
  }

  /** Applies a partial update to a coupon of one course. */
  private async update(
    courseId: string,
    couponId: string,
    input: UpdateCouponInput,
  ): Promise<CouponView> {
    const coupon = await this.coupons.findOne({
      where: { id: couponId, courseId },
    });
    if (!coupon) {
      throw couponNotFound();
    }

    const type = input.type ?? coupon.type;
    const value = input.value ?? coupon.value;
    const startsAt =
      input.startsAt !== undefined ? input.startsAt : coupon.startsAt?.toISOString() ?? null;
    const expiresAt =
      input.expiresAt !== undefined ? input.expiresAt : coupon.expiresAt?.toISOString() ?? null;
    assertValidCombination(type, value, startsAt, expiresAt);

    if (input.code !== undefined) coupon.code = normalizeCode(input.code);
    if (input.title !== undefined) coupon.title = input.title;
    if (input.type !== undefined) coupon.type = input.type;
    if (input.value !== undefined) coupon.value = input.value;
    if (input.active !== undefined) coupon.active = input.active;
    if (input.startsAt !== undefined) coupon.startsAt = parseDate(input.startsAt);
    if (input.expiresAt !== undefined) coupon.expiresAt = parseDate(input.expiresAt);
    if (input.maxRedemptions !== undefined) {
      coupon.maxRedemptions = input.maxRedemptions;
    }

    try {
      return toCouponView(await this.coupons.save(coupon));
    } catch (error) {
      throw translateUniqueCode(error);
    }
  }

  /** Deletes a coupon scoped to one course. */
  private async remove(courseId: string, couponId: string): Promise<void> {
    const result = await this.coupons.delete({ id: couponId, courseId });
    if (!result.affected) {
      throw couponNotFound();
    }
  }
}

/** Normalizes a coupon code to the stored uppercase form. */
function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Parses an optional ISO date string. */
function parseDate(value: string | null | undefined): Date | null {
  return value ? new Date(value) : null;
}

/** Validates the type/value/date combination shared by create and update. */
function assertValidCombination(
  type: CouponType,
  value: number,
  startsAt: string | null,
  expiresAt: string | null,
): void {
  if (type === 'percent' && (value < 1 || value > 100)) {
    throw new BadRequestException({
      code: COUPON_ERRORS.couponValueInvalid,
      message: 'A percent discount must be between 1 and 100.',
    });
  }
  if (type === 'fixed' && value < 1) {
    throw new BadRequestException({
      code: COUPON_ERRORS.couponValueInvalid,
      message: 'A fixed discount must be at least one cent.',
    });
  }
  if (startsAt && expiresAt && new Date(startsAt) >= new Date(expiresAt)) {
    throw new BadRequestException({
      code: COUPON_ERRORS.couponValueInvalid,
      message: 'The coupon must start before it expires.',
    });
  }
}

/** Throws the domain error when a coupon is not currently usable. */
function assertCouponUsable(coupon: Coupon): void {
  const now = new Date();
  if (!coupon.active) {
    throw new BadRequestException({
      code: COUPON_ERRORS.couponInactive,
      message: 'This coupon is not active.',
    });
  }
  if (coupon.startsAt && new Date(coupon.startsAt) > now) {
    throw new BadRequestException({
      code: COUPON_ERRORS.couponNotStarted,
      message: 'This coupon is not available yet.',
    });
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt) < now) {
    throw new BadRequestException({
      code: COUPON_ERRORS.couponExpired,
      message: 'This coupon has expired.',
    });
  }
  if (
    coupon.maxRedemptions !== null &&
    coupon.redemptionCount >= coupon.maxRedemptions
  ) {
    throw new BadRequestException({
      code: COUPON_ERRORS.couponExhausted,
      message: 'This coupon has reached its redemption limit.',
    });
  }
}

/** Builds the canonical coupon-not-found exception. */
function couponNotFound(): NotFoundException {
  return new NotFoundException({
    code: COUPON_ERRORS.couponNotFound,
    message: 'Coupon not found.',
  });
}

/** Translates the unique code index into the domain conflict. */
function translateUniqueCode(error: unknown): never {
  if (uniqueViolationConstraint(error) === COUPON_CODE_INDEX) {
    throw new ConflictException({
      code: COUPON_ERRORS.couponCodeTaken,
      message: 'That coupon code already exists for this course.',
    });
  }
  throw error;
}

/** Escapes LIKE wildcards so search is a literal substring match. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/** Repository helper exported for tests that need the datasource. */
export type CouponDataSource = DataSource;
