import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { createE2eApp } from './setup/app.js';
import {
  bearer,
  loginForToken,
  seedVerifiedUser,
  truncateForAuthorization,
} from './setup/authorization.js';
import { clearAuthKeys } from './setup/redis.js';

const PASSWORD = 'Str0ngPassw';

/** Seed an enrollment directly; commerce writes arrive in the next phase. */
async function seedEnrollment(
  dataSource: DataSource,
  userId: string,
  courseId: string,
  status: 'active' | 'revoked' = 'active',
  enrolledAgo = '0 seconds',
): Promise<string> {
  const rows = await dataSource.query<{ id: string }[]>(
    `INSERT INTO "enrollments" ("userId", "courseId", "status", "enrolledAt", "revokedAt")
     VALUES ($1, $2, $3, now() - interval '${enrolledAgo}', ${
       status === 'revoked' ? "now()" : "NULL"
     })
     RETURNING "id"`,
    [userId, courseId, status],
  );
  return rows[0].id;
}

describe('Enrollments (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerToken: string;
  let learnerId: string;
  let learnerToken: string;
  let outsiderId: string;

  const suffix = randomUUID().slice(0, 8);
  const ownerEmail = `enroll_owner_${suffix}@example.com`;
  const learnerEmail = `enroll_learner_${suffix}@example.com`;
  const outsiderEmail = `enroll_outsider_${suffix}@example.com`;

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);

    await truncateForAuthorization(dataSource);
    await resetCommerceTables(dataSource);

    await seedVerifiedUser(dataSource, {
      email: ownerEmail,
      username: `enroll_owner_${suffix}`,
      password: PASSWORD,
      isContentCreator: true,
    });
    learnerId = await seedVerifiedUser(dataSource, {
      email: learnerEmail,
      username: `enroll_learner_${suffix}`,
      password: PASSWORD,
    });
    outsiderId = await seedVerifiedUser(dataSource, {
      email: outsiderEmail,
      username: `enroll_outsider_${suffix}`,
      password: PASSWORD,
    });

    ownerToken = await loginForToken(app, ownerEmail, PASSWORD);
    learnerToken = await loginForToken(app, learnerEmail, PASSWORD);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetCommerceTables(dataSource);
    await clearAuthKeys();
  });

  /** Creates a published course owned by the test creator. */
  async function createPublishedCourse(payload: Record<string, unknown> = {}) {
    const created = await request(app.getHttpServer())
      .post('/courses')
      .set(bearer(ownerToken))
      .send({
        title: payload.title ?? 'Enrollment course',
        slug: payload.slug ?? `enrollment-course-${randomUUID().slice(0, 8)}`,
        ...payload,
      })
      .expect(201);

    if (payload.status === 'published' || payload.status === undefined) {
      await request(app.getHttpServer())
        .patch(`/courses/${created.body.data.id}`)
        .set(bearer(ownerToken))
        .send({ status: 'published' })
        .expect(200);
    }

    return created.body.data as { id: string; [key: string]: unknown };
  }

  it('requires authentication for My Learning', async () => {
    await request(app.getHttpServer()).get('/enrollments/mine').expect(401);
  });

  it('answers an empty page for a learner without enrollments', async () => {
    const response = await request(app.getHttpServer())
      .get('/enrollments/mine')
      .set(bearer(learnerToken))
      .expect(200);

    expect(response.body.data.page).toEqual([]);
    expect(response.body.data.pagination.total).toBe(0);
  });

  it('lists active enrollments newest first and pages them', async () => {
    const older = await createPublishedCourse({
      title: 'Older course',
      slug: `enroll-older-${suffix}`,
    });
    const newer = await createPublishedCourse({
      title: 'Newer course',
      slug: `enroll-newer-${suffix}`,
    });
    const refunded = await createPublishedCourse({
      title: 'Refunded course',
      slug: `enroll-refunded-${suffix}`,
    });

    await seedEnrollment(dataSource, learnerId, older.id, 'active', '2 hours');
    await seedEnrollment(dataSource, learnerId, newer.id, 'active', '1 hour');
    await seedEnrollment(
      dataSource,
      learnerId,
      refunded.id,
      'revoked',
      '3 hours',
    );

    const all = await request(app.getHttpServer())
      .get('/enrollments/mine')
      .set(bearer(learnerToken))
      .expect(200);
    expect(all.body.data.pagination.total).toBe(2);
    expect(all.body.data.page.map((row: { status: string }) => row.status)).toEqual(
      ['active', 'active'],
    );
    expect(
      all.body.data.page.map(
        (row: { course: { id: string } }) => row.course.id,
      ),
    ).toEqual([newer.id, older.id]);
    expect(all.body.data.page[0].course.contentAvailable).toBe(true);

    const firstPage = await request(app.getHttpServer())
      .get('/enrollments/mine?page=1&limit=1')
      .set(bearer(learnerToken))
      .expect(200);
    expect(firstPage.body.data.page).toHaveLength(1);
    expect(firstPage.body.data.page[0].course.title).toBe('Newer course');
    expect(firstPage.body.data.pagination.totalPages).toBe(2);
  });

  it('keeps soft-deleted courses listed with content unavailable', async () => {
    const course = await createPublishedCourse({
      title: 'Doomed course',
      slug: `enroll-doomed-${suffix}`,
    });
    await seedEnrollment(dataSource, learnerId, course.id);

    await request(app.getHttpServer())
      .delete(`/courses/${course.id}`)
      .set(bearer(ownerToken))
      .expect(200);

    const mine = await request(app.getHttpServer())
      .get('/enrollments/mine')
      .set(bearer(learnerToken))
      .expect(200);
    expect(mine.body.data.page[0].course).toMatchObject({
      id: course.id,
      title: 'Doomed course',
      contentAvailable: false,
    });

    await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(learnerToken))
      .expect(404);
  });

  it('grants enrollees access after the course leaves the catalog', async () => {
    const course = await createPublishedCourse({
      title: 'Gone private',
      slug: `enroll-private-${suffix}`,
    });
    await request(app.getHttpServer())
      .patch(`/courses/${course.id}`)
      .set(bearer(ownerToken))
      .send({ status: 'archived', visibility: 'private' })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(learnerToken))
      .expect(404);

    await seedEnrollment(dataSource, learnerId, course.id);

    const enrolled = await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(learnerToken))
      .expect(200);
    expect(enrolled.body.data.viewer).toEqual({
      isOwner: false,
      enrollmentStatus: 'active',
      canAccessContent: true,
      isPurchasable: false,
    });
  });

  it('reports revoked enrollments as hidden again', async () => {
    const course = await createPublishedCourse({
      title: 'Revoked access',
      slug: `enroll-revoked-${suffix}`,
    });
    const enrollmentId = await seedEnrollment(
      dataSource,
      learnerId,
      course.id,
    );
    // The enrollment is the only thing keeping the course visible here.
    await request(app.getHttpServer())
      .patch(`/courses/${course.id}`)
      .set(bearer(ownerToken))
      .send({ status: 'archived', visibility: 'private' })
      .expect(200);
    await dataSource.query(
      `UPDATE "enrollments" SET "status" = 'revoked', "revokedAt" = now() WHERE "id" = $1`,
      [enrollmentId],
    );

    await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(learnerToken))
      .expect(404);
  });

  it('attaches viewer state to every visible course detail', async () => {
    const course = await createPublishedCourse({
      title: 'Viewer course',
      slug: `enroll-viewer-${suffix}`,
      priceCents: 4900,
    });

    const anonymous = await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .expect(200);
    expect(anonymous.body.data.viewer).toEqual({
      isOwner: false,
      enrollmentStatus: null,
      canAccessContent: false,
      isPurchasable: true,
    });

    const owner = await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(ownerToken))
      .expect(200);
    expect(owner.body.data.viewer).toEqual({
      isOwner: true,
      enrollmentStatus: null,
      canAccessContent: true,
      isPurchasable: false,
    });

    await seedEnrollment(dataSource, learnerId, course.id);
    const learner = await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(learnerToken))
      .expect(200);
    expect(learner.body.data.viewer).toEqual({
      isOwner: false,
      enrollmentStatus: 'active',
      canAccessContent: true,
      isPurchasable: false,
    });
  });

  it('classifies lesson video sources and access for each viewer', async () => {
    const paid = await createPublishedCourse({
      title: 'Paid media course',
      slug: `enroll-paid-${suffix}`,
      priceCents: 2500,
    });
    const section = await (
      await request(app.getHttpServer())
        .post(`/courses/${paid.id}/sections`)
        .set(bearer(ownerToken))
        .send({ title: 'Module 1' })
        .expect(201)
    ).body.data;

    const paidLesson = (
      await request(app.getHttpServer())
        .post(`/courses/${paid.id}/sections/${section.id}/lessons`)
        .set(bearer(ownerToken))
        .send({
          title: 'Locked deep dive',
          videoUrl: 'https://videos.example.com/deep.mp4',
        })
        .expect(201)
    ).body.data;
    const previewLesson = (
      await request(app.getHttpServer())
        .post(`/courses/${paid.id}/sections/${section.id}/lessons`)
        .set(bearer(ownerToken))
        .send({
          title: 'Free tour',
          videoUrl: 'https://videos.example.com/tour.mp4',
          isPreview: true,
        })
        .expect(201)
    ).body.data;
    const noVideoLesson = (
      await request(app.getHttpServer())
        .post(`/courses/${paid.id}/sections/${section.id}/lessons`)
        .set(bearer(ownerToken))
        .send({ title: 'Reading only' })
        .expect(201)
    ).body.data;

    const anonymous = await request(app.getHttpServer())
      .get(`/courses/${paid.id}/curriculum`)
      .expect(200);
    const byId = (response: {
      body: { data: { sections: unknown[] } };
    }) =>
      Object.fromEntries(
        (
          response.body.data.sections as {
            lessons: { id: string; [key: string]: unknown }[];
          }[]
        )
          .flatMap((row) => row.lessons)
          .map((lesson) => [lesson.id, lesson]),
      );
    const anonLessons = byId(anonymous);
    expect(anonLessons[paidLesson.id]).toMatchObject({
      hasVideo: true,
      videoSource: 'external',
      videoAccess: 'locked',
      videoUrl: null,
    });
    expect(anonLessons[previewLesson.id]).toMatchObject({
      videoAccess: 'unlocked',
      videoUrl: 'https://videos.example.com/tour.mp4',
    });
    expect(anonLessons[noVideoLesson.id]).toMatchObject({
      hasVideo: false,
      videoSource: null,
      videoAccess: 'unavailable',
    });

    await seedEnrollment(dataSource, learnerId, paid.id);
    const enrolledLessons = byId(
      await request(app.getHttpServer())
        .get(`/courses/${paid.id}/curriculum`)
        .set(bearer(learnerToken))
        .expect(200),
    );
    expect(enrolledLessons[paidLesson.id]).toMatchObject({
      videoSource: 'external',
      videoAccess: 'insecure',
      videoUrl: null,
    });

    const ownerLessons = byId(
      await request(app.getHttpServer())
        .get(`/courses/${paid.id}/curriculum`)
        .set(bearer(ownerToken))
        .expect(200),
    );
    expect(ownerLessons[paidLesson.id]).toMatchObject({
      videoAccess: 'unlocked',
      videoUrl: 'https://videos.example.com/deep.mp4',
    });

    const free = await createPublishedCourse({
      title: 'Free media course',
      slug: `enroll-free-${suffix}`,
    });
    const freeSection = await (
      await request(app.getHttpServer())
        .post(`/courses/${free.id}/sections`)
        .set(bearer(ownerToken))
        .send({ title: 'Module 1' })
        .expect(201)
    ).body.data;
    const freeLesson = (
      await request(app.getHttpServer())
        .post(`/courses/${free.id}/sections/${freeSection.id}/lessons`)
        .set(bearer(ownerToken))
        .send({
          title: 'Open lesson',
          videoUrl: 'https://videos.example.com/open.mp4',
        })
        .expect(201)
    ).body.data;
    await seedEnrollment(dataSource, learnerId, free.id);

    const freeLessons = byId(
      await request(app.getHttpServer())
        .get(`/courses/${free.id}/curriculum`)
        .set(bearer(learnerToken))
        .expect(200),
    );
    expect(freeLessons[freeLesson.id]).toMatchObject({
      videoAccess: 'unlocked',
      videoUrl: 'https://videos.example.com/open.mp4',
    });
  });

  it('omits viewer state from list responses', async () => {
    const course = await createPublishedCourse({
      title: 'Listed course',
      slug: `enroll-listed-${suffix}`,
    });

    const list = await request(app.getHttpServer())
      .get('/courses')
      .set(bearer(learnerToken))
      .expect(200);
    expect(list.body.data.page[0]).not.toHaveProperty('viewer');

    const mine = await request(app.getHttpServer())
      .get('/courses/mine')
      .set(bearer(ownerToken))
      .expect(200);
    expect(mine.body.data.page[0].id).toBe(course.id);
    expect(mine.body.data.page[0]).not.toHaveProperty('viewer');
  });

  it('enforces the enrollment database invariants', async () => {
    const course = await createPublishedCourse({
      title: 'Constraint course',
      slug: `enroll-constraint-${suffix}`,
    });
    await seedEnrollment(dataSource, learnerId, course.id);

    await expect(
      seedEnrollment(dataSource, learnerId, course.id),
    ).rejects.toThrow(/UQ_enrollments_user_course|duplicate key/);

    await expect(
      dataSource.query(
        `INSERT INTO "enrollments" ("userId", "courseId", "status") VALUES ($1, $2, 'revoked')`,
        [outsiderId, course.id],
      ),
    ).rejects.toThrow(/CHK_enrollments_revoked_state|violates check constraint/);

    // A revoked enrollment for a different user is fine once revokedAt is set.
    await seedEnrollment(dataSource, outsiderId, course.id, 'revoked', '1 hour');
  });
});

/** Wipes enrollment + course data while keeping the seeded accounts. */
async function resetCommerceTables(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    'TRUNCATE TABLE enrollments, lessons, course_sections, course_catalogs, courses, catalogs, audit_logs CASCADE',
  );
}
