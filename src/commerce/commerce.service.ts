import {
  ConflictException,
  NotFoundException,
  Injectable,
} from '@nestjs/common';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { COMMON_ERROR_CODES } from '../common/http/error-codes.js';
import { uniqueViolationConstraint } from '../database/unique-violation.js';
import { Course } from '../courses/course.entity.js';
import { COURSE_ERRORS } from '../courses/courses.error-codes.js';
import { Enrollment } from '../enrollments/enrollment.entity.js';
import { Wallet } from '../wallets/wallet.entity.js';
import { WalletMovementService } from '../wallets/wallet-movement.service.js';
import { WalletsReadService } from '../wallets/wallets-read.service.js';
import type { WalletView } from '../wallets/wallet.view.js';
import { Purchase } from './purchase.entity.js';
import { COMMERCE_ERRORS } from './commerce.error-codes.js';
import { CouponsService } from '../coupons/coupons.service.js';
import type { Coupon } from '../coupons/coupon.entity.js';
import type { PurchaseView } from './purchase.view.js';
import { purchaseViewFromEntity } from './purchase.view.js';
import type { AuthenticatedUser } from '../identity/decorators/current-user.decorator.js';

/** Database index enforcing one purchase per `(buyerId, idempotencyKey)`. */
const PURCHASE_IDEMPOTENCY_INDEX = 'UQ_purchases_idempotency';

/** Database index enforcing the durable `(userId, courseId)` enrollment. */
const ENROLLMENT_PAIR_INDEX = 'uq_enrollments_user_course';

/** Result of a purchase or refund command, replay-aware. */
export interface PurchaseResult {
  purchase: PurchaseView;
  wallet: WalletView;
  /** `true` when the idempotency key matched an earlier identical command. */
  replayed: boolean;
}

/**
 * Purchase and refund orchestration — the sole writer of enrollments.
 *
 * One `POST /courses/:id/enrollment` covers paid and free acquisition: the
 * course row is locked, the wallet is debited against `system:course_revenue`
 * through `WalletMovementService`, the durable enrollment is inserted or
 * reactivated, the purchase history row records everything, and a fresh
 * `Idempotency-Key` replay returns the original outcome without moving money.
 * Admin refunds reverse the same chain: revenue back to the wallet, enrollment
 * revoked, purchase flipped, `enrollmentCount` maintained.
 */
@Injectable()
export class CommerceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly movements: WalletMovementService,
    private readonly wallets: WalletsReadService,
    private readonly coupons: CouponsService,
  ) {}

  /**
   * Acquires a published public course for the caller.
   *
   * @param actor - Authenticated buyer.
   * @param courseId - Course to purchase (or enroll in when free).
   * @param idempotencyKey - Client deduplication key, unique per buyer.
   * @returns The purchase, the buyer wallet afterwards and the replay flag.
   */
  async purchase(
    actor: AuthenticatedUser,
    courseId: string,
    idempotencyKey: string,
    couponCode?: string,
  ): Promise<PurchaseResult> {
    try {
      return await this.dataSource.transaction((manager) =>
        this.applyPurchase(manager, actor, courseId, idempotencyKey, couponCode),
      );
    } catch (error) {
      const constraint = uniqueViolationConstraint(error);
      if (constraint === PURCHASE_IDEMPOTENCY_INDEX) {
        return this.replayPurchase(actor.id, courseId, idempotencyKey);
      }
      if (constraint === ENROLLMENT_PAIR_INDEX) {
        throw new ConflictException({
          code: COMMERCE_ERRORS.alreadyEnrolled,
          message: 'You are already enrolled in this course.',
        });
      }
      throw error;
    }
  }

  /** One-transaction acquisition: course lock, debit, enrollment, history. */
  private async applyPurchase(
    manager: EntityManager,
    actor: AuthenticatedUser,
    courseId: string,
    idempotencyKey: string,
    couponCode?: string,
  ): Promise<PurchaseResult> {
    const course = await manager.getRepository(Course).findOne({
      where: { id: courseId, deletedAt: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    // Unpublished or private courses answer 404 so existence is not disclosed.
    if (
      !course ||
      course.status !== 'published' ||
      course.visibility !== 'public'
    ) {
      throw new NotFoundException({
        code: COURSE_ERRORS.courseNotFound,
        message: 'Course not found.',
      });
    }
    if (course.ownerId === actor.id) {
      throw new ConflictException({
        code: COMMERCE_ERRORS.courseNotPurchasable,
        message: 'You own this course; no purchase is needed.',
      });
    }

    const purchases = manager.getRepository(Purchase);
    const existing = await purchases.findOne({
      where: { buyerId: actor.id, idempotencyKey },
    });
    if (existing) {
      this.assertSamePurchase(existing, courseId);
      return {
        purchase: await this.purchaseView(manager, existing.id),
        wallet: await this.wallets.walletForUser(actor.id),
        replayed: true,
      };
    }

    const enrollments = manager.getRepository(Enrollment);
    const enrollment = await enrollments.findOne({
      where: { userId: actor.id, courseId },
      lock: { mode: 'pessimistic_write' },
    });
    if (enrollment && enrollment.status === 'active') {
      throw new ConflictException({
        code: COMMERCE_ERRORS.alreadyEnrolled,
        message: 'You are already enrolled in this course.',
      });
    }

    // A coupon is optional and locked here so concurrent uses cannot exceed
    // its redemption cap. The discount is capped at the course price.
    const coupon: Coupon | null = couponCode
      ? await this.coupons.resolveForPurchase(
          manager,
          courseId,
          couponCode,
          actor.id,
        )
      : null;
    const discountCents = coupon
      ? this.coupons.discountFor(coupon, BigInt(course.priceCents))
      : 0n;
    const amountCents = BigInt(course.priceCents) - discountCents;
    let purchaseTransactionId: string | null = null;
    let lockedWallet: Wallet | null = null;

    if (amountCents > 0n) {
      lockedWallet = await manager.getRepository(Wallet).findOne({
        where: { userId: actor.id },
        lock: { mode: 'pessimistic_write' },
      });
      const posting = await this.movements.postPurchase(manager, {
        buyerUserId: actor.id,
        wallet: lockedWallet,
        amountCents,
        actorUserId: actor.id,
        description: `Course purchase: ${course.title}`,
      });
      if (!posting.ok) {
        throw new ConflictException({
          code: COMMERCE_ERRORS.insufficientFunds,
          message: 'Your wallet balance is too low for this purchase.',
          requiredCents: amountCents.toString(),
          balanceCents: posting.balanceCents,
        });
      }
      purchaseTransactionId = posting.transaction.id;
    }

    let active: Enrollment;
    if (enrollment) {
      enrollment.status = 'active';
      enrollment.revokedAt = null;
      active = await enrollments.save(enrollment);
    } else {
      active = await enrollments.save(
        enrollments.create({
          userId: actor.id,
          courseId,
          status: 'active',
        }),
      );
    }

    const purchase = await purchases.save(
      purchases.create({
        buyerId: actor.id,
        sellerId: course.ownerId,
        courseId,
        enrollmentId: active.id,
        amountCents: amountCents.toString(),
        currency: 'USD',
        status: 'completed',
        idempotencyKey,
        purchaseTransactionId,
      }),
    );

    if (coupon) {
      await this.coupons.recordRedemption(
        manager,
        coupon,
        actor.id,
        courseId,
        purchase.id,
        discountCents,
      );
    }

    course.enrollmentCount += 1;
    await manager.getRepository(Course).save(course);

    return {
      purchase: await this.purchaseView(manager, undefined, {
        buyerId: actor.id,
        courseId,
      }),
      // The committed balance is not visible inside this transaction yet, so
      // paid purchases project the post-debit balance from the locked row.
      wallet: amountCents
        ? walletViewAfter(lockedWallet, actor.id, (current) =>
            current - amountCents,
          )
        : await this.wallets.walletForUser(actor.id),
      replayed: false,
    };
  }

  /** Re-reads the committed purchase after a racing duplicate aborted. */
  private async replayPurchase(
    buyerId: string,
    courseId: string,
    idempotencyKey: string,
  ): Promise<PurchaseResult> {
    const purchase = await this.dataSource.getRepository(Purchase).findOne({
      where: { buyerId, idempotencyKey },
    });
    if (!purchase) {
      throw new ConflictException({
        code: COMMON_ERROR_CODES.idempotencyKeyReused,
        message: 'The Idempotency-Key is already being settled. Retry shortly.',
      });
    }
    this.assertSamePurchase(purchase, courseId);

    return {
      purchase: await this.purchaseView(this.dataSource.manager, purchase.id),
      wallet: await this.wallets.walletForUser(buyerId),
      replayed: true,
    };
  }

  /**
   * Refunds a completed purchase (admin command).
   *
   * @param actor - Admin issuing the refund.
   * @param purchaseId - Purchase to refund.
   * @param idempotencyKey - Client deduplication key for this command.
   * @param reason - Optional reason stored on the refund and journal row.
   */
  async refund(
    actor: AuthenticatedUser,
    purchaseId: string,
    idempotencyKey: string,
    reason?: string,
  ): Promise<PurchaseResult> {
    return this.dataSource.transaction((manager) =>
      this.applyRefund(manager, actor, purchaseId, idempotencyKey, reason),
    );
  }

  /** One-transaction refund: purchase lock, credit, revoke, flip history. */
  private async applyRefund(
    manager: EntityManager,
    actor: AuthenticatedUser,
    purchaseId: string,
    idempotencyKey: string,
    reason?: string,
  ): Promise<PurchaseResult> {
    const purchases = manager.getRepository(Purchase);
    const purchase = await purchases.findOne({
      where: { id: purchaseId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!purchase) {
      throw new NotFoundException({
        code: COMMERCE_ERRORS.purchaseNotFound,
        message: 'Purchase not found.',
      });
    }
    if (purchase.status === 'refunded') {
      if (purchase.refundIdempotencyKey !== idempotencyKey) {
        throw new ConflictException({
          code: COMMERCE_ERRORS.alreadyRefunded,
          message: 'This purchase has already been refunded.',
        });
      }
      return {
        purchase: await this.purchaseView(manager, purchase.id),
        wallet: await this.wallets.walletForUser(purchase.buyerId),
        replayed: true,
      };
    }

    const amountCents = BigInt(purchase.amountCents);
    let refundTransactionId: string | null = purchase.refundTransactionId;
    let lockedWallet: Wallet | null = null;

    if (amountCents > 0n) {
      lockedWallet = await manager.getRepository(Wallet).findOne({
        where: { userId: purchase.buyerId },
        lock: { mode: 'pessimistic_write' },
      });
      const course = await manager
        .getRepository(Course)
        .findOne({ where: { id: purchase.courseId } });
      const transaction = await this.movements.postRefund(manager, {
        buyerUserId: purchase.buyerId,
        wallet: lockedWallet,
        amountCents,
        actorUserId: actor.id,
        description: `Course refund: ${course?.title ?? purchase.courseId}`,
      });
      refundTransactionId = transaction.id;
    }

    const enrollments = manager.getRepository(Enrollment);
    const enrollment = await enrollments.findOne({
      where: { userId: purchase.buyerId, courseId: purchase.courseId },
      lock: { mode: 'pessimistic_write' },
    });
    if (enrollment && enrollment.status === 'active') {
      enrollment.status = 'revoked';
      enrollment.revokedAt = new Date();
      await enrollments.save(enrollment);

      const courses = manager.getRepository(Course);
      const course = await courses.findOne({
        where: { id: purchase.courseId },
        lock: { mode: 'pessimistic_write' },
      });
      if (course && course.enrollmentCount > 0) {
        course.enrollmentCount -= 1;
        await courses.save(course);
      }
    }

    purchase.status = 'refunded';
    purchase.refundedAt = new Date();
    purchase.refundTransactionId = refundTransactionId;
    purchase.refundedById = actor.id;
    purchase.refundIdempotencyKey = idempotencyKey;
    purchase.refundReason = reason ?? null;
    await purchases.save(purchase);

    // A refund releases the coupon usage so the learner can use it again.
    await this.coupons.releaseRedemption(manager, purchase.id);

    return {
      purchase: await this.purchaseView(manager, purchase.id),
      wallet: amountCents
        ? walletViewAfter(lockedWallet, purchase.buyerId, (current) =>
            current + amountCents,
          )
        : await this.wallets.walletForUser(purchase.buyerId),
      replayed: false,
    };
  }

  /** Same key + same course replays; any difference is a conflict. */
  private assertSamePurchase(purchase: Purchase, courseId: string): void {
    if (purchase.courseId !== courseId) {
      throw new ConflictException({
        code: COMMON_ERROR_CODES.idempotencyKeyReused,
        message:
          'The Idempotency-Key was already used for a different purchase.',
      });
    }
  }
  /** Reads one purchase view joined with its course (and buyer names). */
  private async purchaseView(
    runner: EntityManager | DataSource,
    purchaseId?: string,
    byPair?: { buyerId: string; courseId: string },
  ): Promise<PurchaseView> {
    const repo = runner.getRepository(Purchase);
    const query = repo
      .createQueryBuilder('purchase')
      .innerJoin(Course, 'course', 'course.id = purchase.courseId')
      .addSelect('course.title', 'courseTitle')
      .orderBy('purchase.createdAt', 'DESC')
      .addOrderBy('purchase.id', 'DESC')
      .take(1);

    if (purchaseId) {
      query.where('purchase.id = :purchaseId', { purchaseId });
    } else if (byPair) {
      query
        .where('purchase.buyerId = :buyerId', { buyerId: byPair.buyerId })
        .andWhere('purchase.courseId = :courseId', {
          courseId: byPair.courseId,
        });
    } else {
      throw new Error('purchaseView requires an id or a buyer/course pair');
    }

    const { raw, entities } = await query.getRawAndEntities();
    const entity = entities[0];
    if (!entity) {
      throw new NotFoundException({
        code: COMMERCE_ERRORS.purchaseNotFound,
        message: 'Purchase not found.',
      });
    }

    return purchaseViewFromEntity(entity, {
      courseTitle: String(raw[0]?.courseTitle ?? ''),
    });
  }
}

/** Projects an uncommitted post-movement balance onto the wallet view. */
function walletViewAfter(
  wallet: Wallet | null,
  userId: string,
  project: (current: bigint) => bigint,
): WalletView {
  const current = BigInt(wallet?.balanceCents ?? '0');
  return {
    walletId: wallet?.id ?? null,
    userId,
    currency: 'USD',
    balanceCents: project(current).toString(),
  };
}
