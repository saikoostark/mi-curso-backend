import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { COMMON_ERROR_CODES } from '../src/common/http/error-codes.js';
import { ATTRIBUTE_ERRORS } from '../src/identity/attributes/attributes.error-codes.js';
import { COURSE_ERRORS } from '../src/courses/courses.error-codes.js';
import { COMMERCE_ERRORS } from '../src/commerce/commerce.error-codes.js';
import { createE2eApp } from './setup/app.js';
import {
  bearer,
  grantAttributesDirectly,
  loginForToken,
  seedVerifiedUser,
  truncateForAuthorization,
} from './setup/authorization.js';
import { truncateForCommerce } from './setup/commerce.js';
import { clearAuthKeys } from './setup/redis.js';

const PASSWORD = 'Str0ngPassw';

describe('Commerce (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerToken: string;
  let learnerId: string;
  let learnerToken: string;
  let adminToken: string;

  const suffix = randomUUID().slice(0, 8);
  const key = (name: string) => `commerce-${suffix}-${name}`;

  const enroll = (courseId: string, idemKey: string, token: string) =>
    request(app.getHttpServer())
      .post(`/courses/${courseId}/enrollment`)
      .set(bearer(token))
      .set('Idempotency-Key', idemKey)
      .send({});

  const credit = (userId: string, amountCents: string, idemKey: string) =>
    request(app.getHttpServer())
      .post(`/admin/wallets/${userId}/credits`)
      .set(bearer(adminToken))
      .set('Idempotency-Key', idemKey)
      .send({ amountCents, reason: `commerce fixture ${idemKey}` });

  const scalar = async (
    sql: string,
    params: unknown[] = [],
  ): Promise<string> => {
    const rows = await dataSource.query<Record<string, string | null>[]>(
      sql,
      params,
    );
    const value = rows[0] ? Object.values(rows[0])[0] : undefined;
    return value === undefined || value === null ? '' : String(value);
  };

  /** Creates a course owned by the test creator; publishes unless asked not to. */
  async function createCourse(
    overrides: Record<string, unknown> = {},
    { publish = true }: { publish?: boolean } = {},
  ) {
    const created = await request(app.getHttpServer())
      .post('/courses')
      .set(bearer(ownerToken))
      .send({
        title: overrides.title ?? `Commerce course ${suffix}`,
        slug: overrides.slug ?? `commerce-course-${randomUUID().slice(0, 8)}`,
        ...overrides,
      })
      .expect(201);

    if (publish) {
      await request(app.getHttpServer())
        .patch(`/courses/${created.body.data.id}`)
        .set(bearer(ownerToken))
        .send({ status: 'published' })
        .expect(200);
    }

    return created.body.data as { id: string; [key: string]: unknown };
  }

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);

    await clearAuthKeys();
    await truncateForAuthorization(dataSource);
    await resetCourseTables(dataSource);
    await truncateForCommerce(dataSource);

    const ownerId = await seedVerifiedUser(dataSource, {
      email: `commerce_owner_${suffix}@example.com`,
      username: `commerce_owner_${suffix}`,
      password: PASSWORD,
    });
    learnerId = await seedVerifiedUser(dataSource, {
      email: `commerce_learner_${suffix}@example.com`,
      username: `commerce_learner_${suffix}`,
      password: PASSWORD,
    });
    const adminId = await seedVerifiedUser(dataSource, {
      email: `commerce_admin_${suffix}@example.com`,
      username: `commerce_admin_${suffix}`,
      password: PASSWORD,
    });
    await grantAttributesDirectly(dataSource, adminId, [
      'wallets:read',
      'wallets:credit',
      'purchases:read',
      'purchases:refund',
    ]);
    expect(ownerId).toBeTruthy();

    ownerToken = await loginForToken(
      app,
      `commerce_owner_${suffix}@example.com`,
      PASSWORD,
    );
    learnerToken = await loginForToken(
      app,
      `commerce_learner_${suffix}@example.com`,
      PASSWORD,
    );
    adminToken = await loginForToken(
      app,
      `commerce_admin_${suffix}@example.com`,
      PASSWORD,
    );
  });

  afterAll(async () => {
    await Promise.race([
      app.close(),
      new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
    ]);
  }, 30_000);

  beforeEach(async () => {
    await resetCourseTables(dataSource);
    await truncateForCommerce(dataSource);
  });

  it('requires authentication and well-formed keys', async () => {
    const course = await createCourse({ priceCents: 100 });
    await request(app.getHttpServer())
      .post(`/courses/${course.id}/enrollment`)
      .send({})
      .expect(401);
    await request(app.getHttpServer()).get('/purchases/mine').expect(401);
    await request(app.getHttpServer()).get('/admin/purchases').expect(401);

    await enroll(course.id, 'bad key with spaces', learnerToken).expect(400);

    const missing = await request(app.getHttpServer())
      .post(`/courses/${course.id}/enrollment`)
      .set(bearer(learnerToken))
      .send({})
      .expect(400);
    expect(missing.body.error.code).toBe(COMMON_ERROR_CODES.badRequest);
  });

  it('rejects callers without the purchase capabilities', async () => {
    const course = await createCourse({ priceCents: 100 });
    const purchase = await enroll(course.id, key('guard'), learnerToken);
    // The learner can always buy; admin surfaces must refuse them.
    expect(purchase.status).toBe(409); // insufficient funds, not auth

    await request(app.getHttpServer())
      .get('/admin/purchases')
      .set(bearer(learnerToken))
      .expect(403);
    await request(app.getHttpServer())
      .post('/admin/purchases/00000000-0000-4000-8000-000000000000/refund')
      .set(bearer(learnerToken))
      .set('Idempotency-Key', key('guard-refund'))
      .send({})
      .expect(403);
  });

  it('answers 404 for unpublished or unknown courses', async () => {
    const draft = await createCourse(
      { slug: `commerce-draft-${suffix}` },
      { publish: false },
    );
    const response = await enroll(draft.id, key('draft'), learnerToken).expect(
      404,
    );
    expect(response.body.error.code).toBe(COURSE_ERRORS.courseNotFound);

    const hidden = await createCourse({ slug: `commerce-hidden-${suffix}` });
    await request(app.getHttpServer())
      .patch(`/courses/${hidden.id}`)
      .set(bearer(ownerToken))
      .send({ visibility: 'private' })
      .expect(200);
    await enroll(hidden.id, key('hidden'), learnerToken).expect(404);

    await enroll(randomUUID(), key('ghost'), learnerToken).expect(404);
  });

  it('refunds the purchase flow end to end with balanced books', async () => {
    const course = await createCourse({
      title: 'Paid commerce course',
      slug: `commerce-paid-${suffix}`,
      priceCents: 4900,
    });

    const broke = await enroll(course.id, key('broke'), learnerToken).expect(
      409,
    );
    expect(broke.body.error.code).toBe(COMMERCE_ERRORS.insufficientFunds);
    expect(broke.body.error.meta).toMatchObject({
      requiredCents: '4900',
      balanceCents: '0',
    });

    await credit(learnerId, '6000', key('fund')).expect(201);

    const bought = await enroll(course.id, key('buy'), learnerToken).expect(
      201,
    );
    expect(bought.body.data).toMatchObject({
      purchase: {
        buyerId: learnerId,
        courseId: course.id,
        courseTitle: 'Paid commerce course',
        amountCents: '4900',
        currency: 'USD',
        status: 'completed',
        purchaseTransactionId: expect.any(String),
        refundTransactionId: null,
        refundedAt: null,
      },
      wallet: { balanceCents: '1100' },
      replayed: false,
    });
    const purchaseId = bought.body.data.purchase.id as string;
    const txId = bought.body.data.purchase.purchaseTransactionId as string;

    // Journal: buyer debited, revenue credited, net zero.
    expect(
      await scalar(
        'SELECT COALESCE(sum("amountCents"), 0)::text FROM "ledger_postings" WHERE "transactionId" = $1',
        [txId],
      ),
    ).toBe('0');
    expect(
      await scalar(
        `SELECT p."amountCents"::text FROM "ledger_postings" p
         JOIN "ledger_accounts" a ON a."id" = p."accountId"
         WHERE p."transactionId" = $1 AND a."systemCode" = 'system:course_revenue'`,
        [txId],
      ),
    ).toBe('4900');

    // Enrollment active; denormalized count maintained.
    const viewer = await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(learnerToken))
      .expect(200);
    expect(viewer.body.data.viewer).toEqual({
      isOwner: false,
      enrollmentStatus: 'active',
      canAccessContent: true,
      isPurchasable: false,
    });
    expect(
      await scalar('SELECT "enrollmentCount"::text FROM "courses" WHERE "id" = $1', [
        course.id,
      ]),
    ).toBe('1');

    // Replay with the same key moves no money.
    const replay = await enroll(course.id, key('buy'), learnerToken).expect(
      201,
    );
    expect(replay.body.data.replayed).toBe(true);
    expect(replay.body.data.purchase.id).toBe(purchaseId);
    expect(replay.body.data.wallet.balanceCents).toBe('1100');

    // Same key for a different course conflicts.
    const other = await createCourse({
      priceCents: 100,
      slug: `commerce-other-${suffix}`,
    });
    const reuse = await enroll(other.id, key('buy'), learnerToken).expect(409);
    expect(reuse.body.error.code).toBe(COMMON_ERROR_CODES.idempotencyKeyReused);

    // Already enrolled (fresh key) conflicts.
    const again = await enroll(course.id, key('again'), learnerToken).expect(
      409,
    );
    expect(again.body.error.code).toBe(COMMERCE_ERRORS.alreadyEnrolled);

    // Ownership is checked before enrollment state.
    const self = await enroll(course.id, key('self'), ownerToken).expect(409);
    expect(self.body.error.code).toBe(COMMERCE_ERRORS.courseNotPurchasable);

    // Admin refunds the purchase.
    const refunded = await request(app.getHttpServer())
      .post(`/admin/purchases/${purchaseId}/refund`)
      .set(bearer(adminToken))
      .set('Idempotency-Key', key('refund'))
      .send({ reason: 'broken lesson' })
      .expect(201);
    expect(refunded.body.data).toMatchObject({
      purchase: {
        status: 'refunded',
        refundTransactionId: expect.any(String),
        refundedAt: expect.any(String),
      },
      wallet: { balanceCents: '6000' },
      replayed: false,
    });

    expect(
      await scalar('SELECT "status" FROM "enrollments" WHERE "courseId" = $1', [
        course.id,
      ]),
    ).toBe('revoked');
    expect(
      await scalar('SELECT "enrollmentCount"::text FROM "courses" WHERE "id" = $1', [
        course.id,
      ]),
    ).toBe('0');

    // Refund replay (same key) is idempotent; another key conflicts.
    const refundReplay = await request(app.getHttpServer())
      .post(`/admin/purchases/${purchaseId}/refund`)
      .set(bearer(adminToken))
      .set('Idempotency-Key', key('refund'))
      .send({ reason: 'broken lesson' })
      .expect(201);
    expect(refundReplay.body.data.replayed).toBe(true);
    expect(refundReplay.body.data.wallet.balanceCents).toBe('6000');

    const refundReuse = await request(app.getHttpServer())
      .post(`/admin/purchases/${purchaseId}/refund`)
      .set(bearer(adminToken))
      .set('Idempotency-Key', key('refund-2'))
      .send({})
      .expect(409);
    expect(refundReuse.body.error.code).toBe(COMMERCE_ERRORS.alreadyRefunded);

    // Repurchase reactivates the same durable enrollment row.
    const rebought = await enroll(course.id, key('rebuy'), learnerToken).expect(
      201,
    );
    expect(rebought.body.data.purchase.id).not.toBe(purchaseId);
    expect(rebought.body.data.wallet.balanceCents).toBe('1100');
    expect(await scalar('SELECT count(*)::text FROM "enrollments"')).toBe('1');
    expect(
      await scalar('SELECT "status" FROM "enrollments" WHERE "courseId" = $1', [
        course.id,
      ]),
    ).toBe('active');

    // Learner journal shows the signed wallet-side legs.
    const journal = await request(app.getHttpServer())
      .get('/wallet/transactions')
      .set(bearer(learnerToken))
      .expect(200);
    const kinds = journal.body.data.page.map(
      (row: { kind: string }) => row.kind,
    );
    expect(kinds.slice(0, 4)).toEqual([
      'course_purchase',
      'course_refund',
      'course_purchase',
      'wallet_credit',
    ]);
  });

  it('refuses to sell a course to its own owner', async () => {
    const course = await createCourse({
      slug: `commerce-own-${suffix}`,
      priceCents: 100,
    });
    const response = await enroll(course.id, key('owner-self'), ownerToken).expect(
      409,
    );
    expect(response.body.error.code).toBe(COMMERCE_ERRORS.courseNotPurchasable);
  });

  it('enrolls for free without any wallet or journal rows', async () => {
    const course = await createCourse({
      title: 'Free commerce course',
      slug: `commerce-free-${suffix}`,
    });

    const response = await enroll(course.id, key('free'), learnerToken).expect(
      201,
    );
    expect(response.body.data.purchase).toMatchObject({
      amountCents: '0',
      status: 'completed',
      purchaseTransactionId: null,
    });
    expect(response.body.data.wallet.balanceCents).toBe('0');
    expect(await scalar('SELECT count(*)::text FROM "wallets"')).toBe('0');
    expect(
      await scalar('SELECT count(*)::text FROM "ledger_transactions"'),
    ).toBe('0');

    const purchases = await request(app.getHttpServer())
      .get('/purchases/mine')
      .set(bearer(learnerToken))
      .expect(200);
    expect(purchases.body.data.pagination.total).toBe(1);
    expect(purchases.body.data.page[0]).toMatchObject({
      courseId: course.id,
      courseTitle: 'Free commerce course',
      status: 'completed',
    });
  });

  it('lists purchases for admins with filter, search and sorting', async () => {
    const cheap = await createCourse({
      title: 'Alpha cheap course',
      slug: `commerce-alpha-${suffix}`,
      priceCents: 500,
    });
    const pricey = await createCourse({
      title: 'Zebra pricey course',
      slug: `commerce-zebra-${suffix}`,
      priceCents: 3000,
    });

    await credit(learnerId, '5000', key('list-fund')).expect(201);
    const first = await enroll(cheap.id, key('list-a'), learnerToken).expect(
      201,
    );
    const second = await enroll(pricey.id, key('list-b'), learnerToken).expect(
      201,
    );

    const denied = await request(app.getHttpServer())
      .get('/admin/purchases')
      .set(bearer(ownerToken))
      .expect(403);
    expect(denied.body.error.code).toBe(ATTRIBUTE_ERRORS.insufficientAttributes);

    const all = await request(app.getHttpServer())
      .get('/admin/purchases')
      .set(bearer(adminToken))
      .expect(200);
    expect(all.body.data.pagination.total).toBe(2);
    expect(
      all.body.data.page.map((row: { id: string }) => row.id),
    ).toEqual([second.body.data.purchase.id, first.body.data.purchase.id]);
    expect(all.body.data.page[0]).toMatchObject({
      buyerUsername: `commerce_learner_${suffix}`,
      buyerEmail: `commerce_learner_${suffix}@example.com`,
      courseTitle: 'Zebra pricey course',
    });

    const searched = await request(app.getHttpServer())
      .get('/admin/purchases')
      .query({ search: 'ALPHA cheap' })
      .set(bearer(adminToken))
      .expect(200);
    expect(searched.body.data.pagination.total).toBe(1);

    const byAmount = await request(app.getHttpServer())
      .get('/admin/purchases')
      .query({ sort: 'amount', order: 'asc' })
      .set(bearer(adminToken))
      .expect(200);
    expect(
      byAmount.body.data.page.map((row: { id: string }) => row.id),
    ).toEqual([first.body.data.purchase.id, second.body.data.purchase.id]);

    await request(app.getHttpServer())
      .post(`/admin/purchases/${first.body.data.purchase.id}/refund`)
      .set(bearer(adminToken))
      .set('Idempotency-Key', key('list-refund'))
      .send({})
      .expect(201);

    const refundedOnly = await request(app.getHttpServer())
      .get('/admin/purchases')
      .query({ status: 'refunded' })
      .set(bearer(adminToken))
      .expect(200);
    expect(refundedOnly.body.data.pagination.total).toBe(1);
    expect(refundedOnly.body.data.page[0].id).toBe(
      first.body.data.purchase.id,
    );
  });
});

/** Wipes course-side data while keeping the seeded accounts. */
async function resetCourseTables(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    'TRUNCATE TABLE purchases, enrollments, lessons, course_sections, course_catalogs, courses, catalogs CASCADE',
  );
}
