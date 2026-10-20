import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { ATTRIBUTE_ERRORS } from '../src/identity/attributes/attributes.error-codes.js';
import { CREATOR_REQUESTS_ATTRIBUTES } from '../src/identity/creator-requests/creator-requests.attributes.js';
import { CREATOR_REQUEST_ERRORS } from '../src/identity/creator-requests/creator-requests.error-codes.js';
import { createE2eApp } from './setup/app.js';
import {
  bearer,
  grantAttributesDirectly,
  loginForToken,
  seedVerifiedUser,
  truncateForAuthorization,
} from './setup/authorization.js';
import { clearAuthKeys } from './setup/redis.js';

const PASSWORD = 'Str0ngPassw';
const MOTIVATION =
  'I have five years of experience building NestJS APIs and want to publish a practical backend course.';

describe('Creator requests (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let counter = 0;

  let applicantId: string;
  let applicantEmail: string;
  let applicantToken: string;
  let adminToken: string;
  let readerToken: string;
  let outsiderToken: string;

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);
    await truncateForAuthorization(dataSource);
    await clearAuthKeys();

    const applicant = uniqueIdentity('applicant');
    applicantEmail = applicant.email;
    applicantId = await seedVerifiedUser(dataSource, {
      ...applicant,
      password: PASSWORD,
    });
    applicantToken = await loginForToken(app, applicant.email, PASSWORD);

    const admin = uniqueIdentity('admin');
    const adminId = await seedVerifiedUser(dataSource, {
      ...admin,
      password: PASSWORD,
    });
    await grantAttributesDirectly(dataSource, adminId, [
      CREATOR_REQUESTS_ATTRIBUTES.read.key,
      CREATOR_REQUESTS_ATTRIBUTES.review.key,
    ]);
    adminToken = await loginForToken(app, admin.email, PASSWORD);

    const reader = uniqueIdentity('reader');
    const readerId = await seedVerifiedUser(dataSource, {
      ...reader,
      password: PASSWORD,
    });
    await grantAttributesDirectly(dataSource, readerId, [
      CREATOR_REQUESTS_ATTRIBUTES.read.key,
    ]);
    readerToken = await loginForToken(app, reader.email, PASSWORD);

    const outsider = uniqueIdentity('outsider');
    await seedVerifiedUser(dataSource, {
      ...outsider,
      password: PASSWORD,
    });
    outsiderToken = await loginForToken(app, outsider.email, PASSWORD);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    // Accounts and their access tokens are stable fixtures; only the
    // request/audit state and capability mutations need resetting per test.
    await dataSource.query('TRUNCATE TABLE creator_requests, audit_logs');
    await dataSource.query(
      'UPDATE "users" SET "isContentCreator" = false WHERE "isContentCreator" = true',
    );
    await clearAuthKeys();
  });

  /** Builds a fresh unique account identity. */
  function uniqueIdentity(prefix: string): {
    email: string;
    username: string;
  } {
    counter += 1;
    return {
      email: `${prefix}-${counter}-${randomUUID()}@example.com`,
      username: `${prefix}_${counter}_${randomUUID().slice(0, 8)}`,
    };
  }

  /** Applies for the applicant and returns the created request id. */
  async function apply(): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/auth/creator-request')
      .set(bearer(applicantToken))
      .send({ motivation: MOTIVATION })
      .expect(201);

    return response.body.data.id as string;
  }

  it('applies once at a time and exposes the latest request to the caller', async () => {
    const created = await request(app.getHttpServer())
      .post('/auth/creator-request')
      .set(bearer(applicantToken))
      .send({ motivation: MOTIVATION })
      .expect(201);

    expect(created.body.data).toMatchObject({
      userId: applicantId,
      email: applicantEmail,
      status: 'pending',
      isContentCreator: false,
      motivation: MOTIVATION,
      rejectionReason: null,
      reviewedByUserId: null,
      reviewedAt: null,
    });

    const latest = await request(app.getHttpServer())
      .get('/auth/creator-request')
      .set(bearer(applicantToken))
      .expect(200);
    expect(latest.body.data.request).toMatchObject({
      id: created.body.data.id,
      status: 'pending',
    });

    const duplicate = await request(app.getHttpServer())
      .post('/auth/creator-request')
      .set(bearer(applicantToken))
      .send({ motivation: MOTIVATION })
      .expect(409);
    expect(duplicate.body.error.code).toBe(
      CREATOR_REQUEST_ERRORS.requestPending,
    );

    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set(bearer(applicantToken))
      .expect(200);
    expect(me.body.data.isContentCreator).toBe(false);
  });

  it('limits the review queue to readers and decisions to reviewers', async () => {
    const requestId = await apply();

    const forbiddenList = await request(app.getHttpServer())
      .get('/creator-requests')
      .set(bearer(outsiderToken))
      .expect(403);
    expect(forbiddenList.body.error.code).toBe(
      ATTRIBUTE_ERRORS.insufficientAttributes,
    );
    expect(forbiddenList.body.error.meta.required).toContain(
      CREATOR_REQUESTS_ATTRIBUTES.read.key,
    );

    const queue = await request(app.getHttpServer())
      .get('/creator-requests')
      .set(bearer(readerToken))
      .expect(200);
    expect(queue.body.data.pagination).toMatchObject({
      page: 1,
      limit: 25,
      total: 1,
      totalPages: 1,
    });
    expect(queue.body.data.page[0]).toMatchObject({
      id: requestId,
      status: 'pending',
      userId: applicantId,
    });

    const searched = await request(app.getHttpServer())
      .get('/creator-requests')
      .query({ search: applicantEmail })
      .set(bearer(readerToken))
      .expect(200);
    expect(searched.body.data.pagination.total).toBe(1);

    const detail = await request(app.getHttpServer())
      .get(`/creator-requests/${requestId}`)
      .set(bearer(adminToken))
      .expect(200);
    expect(detail.body.data.email).toBe(applicantEmail);

    const forbiddenReview = await request(app.getHttpServer())
      .post(`/creator-requests/${requestId}/approve`)
      .set(bearer(readerToken))
      .expect(403);
    expect(forbiddenReview.body.error.code).toBe(
      ATTRIBUTE_ERRORS.insufficientAttributes,
    );
    expect(forbiddenReview.body.error.meta.required).toContain(
      CREATOR_REQUESTS_ATTRIBUTES.review.key,
    );
  });

  it('approves a request, grants the flag and refuses a second decision', async () => {
    const requestId = await apply();

    const approved = await request(app.getHttpServer())
      .post(`/creator-requests/${requestId}/approve`)
      .set(bearer(adminToken))
      .expect(200);
    expect(approved.body.data).toMatchObject({
      id: requestId,
      status: 'approved',
      isContentCreator: true,
    });
    expect(approved.body.data.reviewedAt).toEqual(expect.any(String));
    expect(approved.body.data.reviewedByUserId).toEqual(expect.any(String));

    // JwtAuthGuard reloads the account, so the existing access token sees the
    // capability immediately without a re-login.
    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set(bearer(applicantToken))
      .expect(200);
    expect(me.body.data.isContentCreator).toBe(true);

    const repeated = await request(app.getHttpServer())
      .post(`/creator-requests/${requestId}/approve`)
      .set(bearer(adminToken))
      .expect(409);
    expect(repeated.body.error.code).toBe(
      CREATOR_REQUEST_ERRORS.requestNotPending,
    );

    const already = await request(app.getHttpServer())
      .post('/auth/creator-request')
      .set(bearer(applicantToken))
      .send({ motivation: MOTIVATION })
      .expect(409);
    expect(already.body.error.code).toBe(
      CREATOR_REQUEST_ERRORS.alreadyContentCreator,
    );

    const pending = await request(app.getHttpServer())
      .get('/creator-requests')
      .set(bearer(adminToken))
      .expect(200);
    expect(pending.body.data.pagination.total).toBe(0);

    const history = await request(app.getHttpServer())
      .get('/creator-requests')
      .query({ status: 'all' })
      .set(bearer(adminToken))
      .expect(200);
    expect(history.body.data.page[0]).toMatchObject({
      id: requestId,
      status: 'approved',
    });
  });

  it('rejects with a reason and lets the applicant apply again', async () => {
    const requestId = await apply();

    const rejected = await request(app.getHttpServer())
      .post(`/creator-requests/${requestId}/reject`)
      .set(bearer(adminToken))
      .send({ reason: 'Please add a course outline.' })
      .expect(200);
    expect(rejected.body.data).toMatchObject({
      status: 'rejected',
      rejectionReason: 'Please add a course outline.',
      isContentCreator: false,
    });

    const latest = await request(app.getHttpServer())
      .get('/auth/creator-request')
      .set(bearer(applicantToken))
      .expect(200);
    expect(latest.body.data.request).toMatchObject({
      id: requestId,
      status: 'rejected',
      rejectionReason: 'Please add a course outline.',
    });

    const reapplied = await request(app.getHttpServer())
      .post('/auth/creator-request')
      .set(bearer(applicantToken))
      .send({ motivation: MOTIVATION })
      .expect(201);
    expect(reapplied.body.data.status).toBe('pending');
  });

  it('revokes the capability through the dedicated capability', async () => {
    await dataSource.query(
      'UPDATE "users" SET "isContentCreator" = true WHERE "id" = $1',
      [applicantId],
    );

    const forbidden = await request(app.getHttpServer())
      .delete(`/users/${applicantId}/content-creator`)
      .set(bearer(outsiderToken))
      .expect(403);
    expect(forbidden.body.error.code).toBe(
      ATTRIBUTE_ERRORS.insufficientAttributes,
    );

    await request(app.getHttpServer())
      .delete(`/users/${applicantId}/content-creator`)
      .set(bearer(adminToken))
      .expect(200);

    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set(bearer(applicantToken))
      .expect(200);
    expect(me.body.data.isContentCreator).toBe(false);

    // Revocation is idempotent and preserves reviewed request history.
    await request(app.getHttpServer())
      .delete(`/users/${applicantId}/content-creator`)
      .set(bearer(adminToken))
      .expect(200);
  });

  it('validates the application and target ids', async () => {
    const short = await request(app.getHttpServer())
      .post('/auth/creator-request')
      .set(bearer(applicantToken))
      .send({ motivation: 'too short' })
      .expect(400);
    expect(short.body.error.code).toBe('validation_failed');

    await request(app.getHttpServer()).get('/auth/creator-request').expect(401);

    await request(app.getHttpServer())
      .get('/creator-requests/not-a-uuid')
      .set(bearer(adminToken))
      .expect(400);

    await request(app.getHttpServer())
      .delete('/users/not-a-uuid/content-creator')
      .set(bearer(adminToken))
      .expect(400);
  });
});
