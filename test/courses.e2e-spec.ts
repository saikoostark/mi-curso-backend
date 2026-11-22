import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { ATTRIBUTE_ERRORS } from '../src/identity/attributes/attributes.error-codes.js';
import { CATALOGS_ATTRIBUTES } from '../src/courses/catalogs/catalogs.attributes.js';
import { CATALOG_ERRORS } from '../src/courses/catalogs/catalogs.error-codes.js';
import { COURSES_ATTRIBUTES } from '../src/courses/courses.attributes.js';
import { COURSE_ERRORS } from '../src/courses/courses.error-codes.js';
import { createE2eApp } from './setup/app.js';
import {
  bearer,
  grantAttributesDirectly,
  loginForToken,
  seedVerifiedUser,
  truncateForAuthorization,
} from './setup/authorization.js';
import { clearAuthKeys, clearCatalogKeys } from './setup/redis.js';

const PASSWORD = 'Str0ngPassw';

describe('Courses (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let adminId: string;
  let readerId: string;
  let creatorId: string;
  let secondCreatorId: string;
  let regularId: string;
  let adminToken: string;
  let readerToken: string;
  let creatorToken: string;
  let secondCreatorToken: string;
  let regularToken: string;

  const suffix = randomUUID().slice(0, 8);
  const adminEmail = `course_admin_${suffix}@example.com`;
  const readerEmail = `course_reader_${suffix}@example.com`;
  const creatorEmail = `course_creator_${suffix}@example.com`;
  const secondCreatorEmail = `course_creator2_${suffix}@example.com`;
  const regularEmail = `course_regular_${suffix}@example.com`;

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);

    await truncateForAuthorization(dataSource);
    await resetCourseTables(dataSource);

    adminId = await seedVerifiedUser(dataSource, {
      email: adminEmail,
      username: `course_admin_${suffix}`,
      password: PASSWORD,
    });
    readerId = await seedVerifiedUser(dataSource, {
      email: readerEmail,
      username: `course_reader_${suffix}`,
      password: PASSWORD,
    });
    creatorId = await seedVerifiedUser(dataSource, {
      email: creatorEmail,
      username: `course_creator_${suffix}`,
      password: PASSWORD,
      isContentCreator: true,
    });
    secondCreatorId = await seedVerifiedUser(dataSource, {
      email: secondCreatorEmail,
      username: `course_creator2_${suffix}`,
      password: PASSWORD,
      isContentCreator: true,
    });
    regularId = await seedVerifiedUser(dataSource, {
      email: regularEmail,
      username: `course_regular_${suffix}`,
      password: PASSWORD,
    });

    await grantAttributesDirectly(dataSource, adminId, [
      ...Object.values(CATALOGS_ATTRIBUTES).map((entry) => entry.key),
      ...Object.values(COURSES_ATTRIBUTES).map((entry) => entry.key),
    ]);
    await grantAttributesDirectly(dataSource, readerId, [
      COURSES_ATTRIBUTES.read.key,
    ]);

    adminToken = await loginForToken(app, adminEmail, PASSWORD);
    readerToken = await loginForToken(app, readerEmail, PASSWORD);
    creatorToken = await loginForToken(app, creatorEmail, PASSWORD);
    secondCreatorToken = await loginForToken(app, secondCreatorEmail, PASSWORD);
    regularToken = await loginForToken(app, regularEmail, PASSWORD);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetCourseTables(dataSource);
    await clearAuthKeys();
    await clearCatalogKeys();
  });

  it('creates drafts for content creators only and enforces ownership', async () => {
    const denied = await request(app.getHttpServer())
      .post('/courses')
      .set(bearer(regularToken))
      .send({ title: 'Not allowed', slug: 'not-allowed' })
      .expect(403);
    expect(denied.body.error.code).toBe(COURSE_ERRORS.contentCreatorRequired);

    const created = await request(app.getHttpServer())
      .post('/courses')
      .set(bearer(creatorToken))
      .send({
        title: 'Practical NestJS APIs',
        slug: 'practical-nestjs-apis',
        description: 'Build production-ready APIs.',
        priceCents: 4900,
      })
      .expect(201);

    expect(created.body.data).toMatchObject({
      ownerId: creatorId,
      title: 'Practical NestJS APIs',
      slug: 'practical-nestjs-apis',
      description: 'Build production-ready APIs.',
      priceCents: 4900,
      visibility: 'public',
      status: 'draft',
      enrollmentCount: 0,
      publishedAt: null,
      catalogs: [],
    });

    const mine = await request(app.getHttpServer())
      .get('/courses/mine')
      .set(bearer(creatorToken))
      .expect(200);
    expect(mine.body.data.page).toHaveLength(1);
    expect(mine.body.data.page[0].id).toBe(created.body.data.id);

    const anonymous = await request(app.getHttpServer())
      .get(`/courses/${created.body.data.id}`)
      .expect(404);
    expect(anonymous.body.error.code).toBe(COURSE_ERRORS.courseNotFound);

    const owner = await request(app.getHttpServer())
      .get(`/courses/${created.body.data.id}`)
      .set(bearer(creatorToken))
      .expect(200);
    expect(owner.body.data.id).toBe(created.body.data.id);

    const otherUpdate = await request(app.getHttpServer())
      .patch(`/courses/${created.body.data.id}`)
      .set(bearer(secondCreatorToken))
      .send({ title: 'Stolen title' })
      .expect(403);
    expect(otherUpdate.body.error.code).toBe(COURSE_ERRORS.courseForbidden);

    const otherDelete = await request(app.getHttpServer())
      .delete(`/courses/${created.body.data.id}`)
      .set(bearer(secondCreatorToken))
      .expect(403);
    expect(otherDelete.body.error.code).toBe(COURSE_ERRORS.courseForbidden);
  });

  it('publishes public courses, keeps private courses owner-only and hides archives', async () => {
    const course = await createOwnCourse(app, creatorToken, {
      title: 'Visibility rules',
      slug: 'visibility-rules',
      priceCents: 0,
    });

    const published = await request(app.getHttpServer())
      .patch(`/courses/${course.id}`)
      .set(bearer(creatorToken))
      .send({ status: 'published' })
      .expect(200);
    expect(published.body.data.status).toBe('published');
    expect(published.body.data.publishedAt).toEqual(expect.any(String));

    await request(app.getHttpServer()).get(`/courses/${course.id}`).expect(200);

    await request(app.getHttpServer())
      .patch(`/courses/${course.id}`)
      .set(bearer(creatorToken))
      .send({ visibility: 'private' })
      .expect(200);

    await request(app.getHttpServer()).get(`/courses/${course.id}`).expect(404);
    await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(secondCreatorToken))
      .expect(404);
    await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(creatorToken))
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/courses/${course.id}`)
      .set(bearer(creatorToken))
      .send({ visibility: 'public', status: 'archived' })
      .expect(200);

    await request(app.getHttpServer()).get(`/courses/${course.id}`).expect(404);
    const owner = await request(app.getHttpServer())
      .get(`/courses/${course.id}`)
      .set(bearer(creatorToken))
      .expect(200);
    expect(owner.body.data.status).toBe('archived');
  });

  it('attaches multiple nested catalogs and validates course payloads', async () => {
    const parent = await createCatalog(app, adminToken, {
      name: 'Alpha catalog',
      slug: 'alpha-catalog',
    });
    const child = await createCatalog(app, adminToken, {
      name: 'Zeta catalog',
      slug: 'zeta-catalog',
      parentId: parent.id,
    });

    const course = await createOwnCourse(app, creatorToken, {
      title: 'Catalog course',
      slug: 'catalog-course',
      catalogIds: [parent.id, child.id],
    });
    expect(course.catalogs.map((entry) => entry.slug)).toEqual([
      'alpha-catalog',
      'zeta-catalog',
    ]);

    const narrowed = await request(app.getHttpServer())
      .patch(`/courses/${course.id}`)
      .set(bearer(creatorToken))
      .send({ catalogIds: [child.id] })
      .expect(200);
    expect(
      narrowed.body.data.catalogs.map((entry: { slug: string }) => entry.slug),
    ).toEqual(['zeta-catalog']);

    const unknownCatalogId = randomUUID();
    const missing = await request(app.getHttpServer())
      .patch(`/courses/${course.id}`)
      .set(bearer(creatorToken))
      .send({ catalogIds: [unknownCatalogId] })
      .expect(400);
    expect(missing.body.error.code).toBe(CATALOG_ERRORS.catalogNotFound);
    expect(missing.body.error.meta.missing).toEqual([unknownCatalogId]);

    const first = await createOwnCourse(app, creatorToken, {
      title: 'Slug conflict',
      slug: 'slug-conflict',
    });
    const duplicate = await request(app.getHttpServer())
      .post('/courses')
      .set(bearer(creatorToken))
      .send({ title: 'Slug conflict 2', slug: 'slug-conflict' })
      .expect(409);
    expect(duplicate.body.error.code).toBe(COURSE_ERRORS.courseSlugTaken);

    await request(app.getHttpServer())
      .delete(`/courses/${first.id}`)
      .set(bearer(creatorToken))
      .expect(200);
    await createOwnCourse(app, creatorToken, {
      title: 'Slug conflict reused',
      slug: 'slug-conflict',
    });

    const invalidPrice = await request(app.getHttpServer())
      .post('/courses')
      .set(bearer(creatorToken))
      .send({ title: 'Bad price', slug: 'bad-price', priceCents: -1 })
      .expect(400);
    expect(invalidPrice.body.error.code).toBe('validation_failed');

    const invalidSlug = await request(app.getHttpServer())
      .post('/courses')
      .set(bearer(creatorToken))
      .send({ title: 'Bad slug', slug: 'Bad Slug' })
      .expect(400);
    expect(invalidSlug.body.error.code).toBe('validation_failed');

    for (const slug of ['ab', 'a'.repeat(121)]) {
      const invalidLength = await request(app.getHttpServer())
        .post('/courses')
        .set(bearer(creatorToken))
        .send({ title: 'Bad slug length', slug })
        .expect(400);
      expect(invalidLength.body.error.code).toBe('validation_failed');
    }
  });

  it('lets administrators list, filter, update, create and delete any course', async () => {
    const first = await request(app.getHttpServer())
      .post('/admin/courses')
      .set(bearer(adminToken))
      .send({
        ownerId: creatorId,
        title: 'Alpha admin course',
        slug: 'alpha-admin-course',
        priceCents: 1000,
      })
      .expect(201);
    const second = await request(app.getHttpServer())
      .post('/admin/courses')
      .set(bearer(adminToken))
      .send({
        ownerId: secondCreatorId,
        title: 'Beta admin course',
        slug: 'beta-admin-course',
      })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/admin/courses/${first.body.data.id}`)
      .set(bearer(adminToken))
      .send({ status: 'published' })
      .expect(200);

    const published = await request(app.getHttpServer())
      .get('/admin/courses?status=published')
      .set(bearer(adminToken))
      .expect(200);
    expect(published.body.data.page).toHaveLength(1);
    expect(published.body.data.page[0].id).toBe(first.body.data.id);

    const owned = await request(app.getHttpServer())
      .get(`/admin/courses?ownerId=${secondCreatorId}`)
      .set(bearer(adminToken))
      .expect(200);
    expect(owned.body.data.page).toHaveLength(1);
    expect(owned.body.data.page[0].id).toBe(second.body.data.id);

    const searched = await request(app.getHttpServer())
      .get('/admin/courses?search=Alpha')
      .set(bearer(adminToken))
      .expect(200);
    expect(searched.body.data.page).toHaveLength(1);
    expect(searched.body.data.page[0].id).toBe(first.body.data.id);

    const sorted = await request(app.getHttpServer())
      .get('/admin/courses?sort=title&order=asc')
      .set(bearer(adminToken))
      .expect(200);
    expect(
      sorted.body.data.page.map((entry: { title: string }) => entry.title),
    ).toEqual(['Alpha admin course', 'Beta admin course']);

    const updated = await request(app.getHttpServer())
      .patch(`/admin/courses/${second.body.data.id}`)
      .set(bearer(adminToken))
      .send({ priceCents: 1200, status: 'published' })
      .expect(200);
    expect(updated.body.data.priceCents).toBe(1200);

    await request(app.getHttpServer())
      .delete(`/admin/courses/${second.body.data.id}`)
      .set(bearer(adminToken))
      .expect(200);
    await request(app.getHttpServer())
      .get(`/admin/courses/${second.body.data.id}`)
      .set(bearer(adminToken))
      .expect(404);

    const ownerNotCreator = await request(app.getHttpServer())
      .post('/admin/courses')
      .set(bearer(adminToken))
      .send({
        ownerId: regularId,
        title: 'Invalid owner',
        slug: 'invalid-owner',
      })
      .expect(400);
    expect(ownerNotCreator.body.error.code).toBe(COURSE_ERRORS.ownerNotCreator);
  });

  it('lists only published public courses for anonymous discovery', async () => {
    const parent = await createCatalog(app, adminToken, {
      name: 'Development',
      slug: 'development',
    });
    const child = await createCatalog(app, adminToken, {
      name: 'Backend',
      slug: 'backend',
      parentId: parent.id,
    });
    const sibling = await createCatalog(app, adminToken, {
      name: 'Design',
      slug: 'design',
    });

    const publishedChild = await createOwnCourse(app, creatorToken, {
      title: 'NestJS APIs',
      slug: 'nestjs-apis',
      catalogIds: [child.id],
    });
    await request(app.getHttpServer())
      .patch(`/courses/${publishedChild.id}`)
      .set(bearer(creatorToken))
      .send({ status: 'published' })
      .expect(200);

    const publishedSibling = await createOwnCourse(app, creatorToken, {
      title: 'Design Basics',
      slug: 'design-basics',
      catalogIds: [sibling.id],
    });
    await request(app.getHttpServer())
      .patch(`/courses/${publishedSibling.id}`)
      .set(bearer(creatorToken))
      .send({ status: 'published' })
      .expect(200);

    // Drafts, private courses and archives stay out of discovery.
    await createOwnCourse(app, creatorToken, {
      title: 'Hidden Draft',
      slug: 'hidden-draft',
    });
    const privateCourse = await createOwnCourse(app, creatorToken, {
      title: 'Private Course',
      slug: 'private-course',
      visibility: 'private',
    });
    await request(app.getHttpServer())
      .patch(`/courses/${privateCourse.id}`)
      .set(bearer(creatorToken))
      .send({ status: 'published' })
      .expect(200);
    const archived = await createOwnCourse(app, creatorToken, {
      title: 'Archived Course',
      slug: 'archived-course',
    });
    await request(app.getHttpServer())
      .patch(`/courses/${archived.id}`)
      .set(bearer(creatorToken))
      .send({ status: 'published' })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/courses/${archived.id}`)
      .set(bearer(creatorToken))
      .send({ status: 'archived' })
      .expect(200);

    const all = await request(app.getHttpServer()).get('/courses').expect(200);
    expect(all.body.data.pagination.total).toBe(2);
    expect(
      all.body.data.page.map((entry: { slug: string }) => entry.slug).sort(),
    ).toEqual(['design-basics', 'nestjs-apis']);

    const byParent = await request(app.getHttpServer())
      .get(`/courses?catalogId=${parent.id}`)
      .expect(200);
    expect(
      byParent.body.data.page.map((entry: { slug: string }) => entry.slug),
    ).toEqual(['nestjs-apis']);

    const searched = await request(app.getHttpServer())
      .get('/courses?search=design')
      .expect(200);
    expect(
      searched.body.data.page.map((entry: { slug: string }) => entry.slug),
    ).toEqual(['design-basics']);

    const sorted = await request(app.getHttpServer())
      .get('/courses?sort=title&order=asc')
      .expect(200);
    expect(
      sorted.body.data.page.map((entry: { title: string }) => entry.title),
    ).toEqual(['Design Basics', 'NestJS APIs']);

    const paged = await request(app.getHttpServer())
      .get('/courses?limit=1&page=2')
      .expect(200);
    expect(paged.body.data.page).toHaveLength(1);
    expect(paged.body.data.pagination).toMatchObject({
      page: 2,
      total: 2,
      totalPages: 2,
      hasNext: false,
      hasPrevious: true,
    });

    const invalidCatalog = await request(app.getHttpServer())
      .get('/courses?catalogId=not-a-uuid')
      .expect(400);
    expect(invalidCatalog.body.error.code).toBe('validation_failed');

    const invalidSort = await request(app.getHttpServer())
      .get('/courses?sort=bogus')
      .expect(400);
    expect(invalidSort.body.error.code).toBe('validation_failed');
  });

  it('guards the admin course surface with concrete capabilities', async () => {
    const created = await request(app.getHttpServer())
      .post('/admin/courses')
      .set(bearer(adminToken))
      .send({
        ownerId: creatorId,
        title: 'Guarded course',
        slug: 'guarded-course',
      })
      .expect(201);

    const creatorDenied = await request(app.getHttpServer())
      .get('/admin/courses')
      .set(bearer(creatorToken))
      .expect(403);
    expect(creatorDenied.body.error.code).toBe(
      ATTRIBUTE_ERRORS.insufficientAttributes,
    );
    expect(creatorDenied.body.error.meta.required).toContain(
      COURSES_ATTRIBUTES.read.key,
    );

    const readerList = await request(app.getHttpServer())
      .get('/admin/courses')
      .set(bearer(readerToken))
      .expect(200);
    expect(readerList.body.data.page).toHaveLength(1);

    await request(app.getHttpServer())
      .get(`/admin/courses/${created.body.data.id}`)
      .set(bearer(readerToken))
      .expect(200);

    await request(app.getHttpServer())
      .post('/admin/courses')
      .set(bearer(readerToken))
      .send({
        ownerId: creatorId,
        title: 'Reader denied',
        slug: 'reader-denied',
      })
      .expect(403);

    await request(app.getHttpServer()).get('/admin/courses').expect(401);
  });
});

/** Creates a course through the owner API and returns its view. */
async function createOwnCourse(
  app: INestApplication<App>,
  token: string,
  payload: Record<string, unknown>,
): Promise<{
  id: string;
  catalogs: { slug: string }[];
  [key: string]: unknown;
}> {
  const response = await request(app.getHttpServer())
    .post('/courses')
    .set(bearer(token))
    .send(payload)
    .expect(201);
  return response.body.data;
}

/** Creates a catalog through the admin API and returns its view. */
async function createCatalog(
  app: INestApplication<App>,
  token: string,
  payload: Record<string, unknown>,
): Promise<{ id: string; [key: string]: unknown }> {
  const response = await request(app.getHttpServer())
    .post('/admin/catalogs')
    .set(bearer(token))
    .send(payload)
    .expect(201);
  return response.body.data;
}

/** Truncates the course/catalog tables without touching seeded accounts. */
async function resetCourseTables(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    'TRUNCATE TABLE course_catalogs, courses, catalogs, audit_logs CASCADE',
  );
}
