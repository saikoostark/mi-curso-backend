import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { ATTRIBUTE_ERRORS } from '../src/identity/attributes/attributes.error-codes.js';
import { CATALOGS_ATTRIBUTES } from '../src/courses/catalogs/catalogs.attributes.js';
import { CATALOG_ERRORS } from '../src/courses/catalogs/catalogs.error-codes.js';
import { COURSES_ATTRIBUTES } from '../src/courses/courses.attributes.js';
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

describe('Catalogs (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let adminId: string;
  let readerId: string;
  let creatorId: string;
  let adminToken: string;
  let readerToken: string;
  let creatorToken: string;

  const suffix = randomUUID().slice(0, 8);
  const adminEmail = `catalog_admin_${suffix}@example.com`;
  const readerEmail = `catalog_reader_${suffix}@example.com`;
  const creatorEmail = `catalog_creator_${suffix}@example.com`;

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);

    await truncateForAuthorization(dataSource);
    await resetCourseTables(dataSource);

    adminId = await seedVerifiedUser(dataSource, {
      email: adminEmail,
      username: `catalog_admin_${suffix}`,
      password: PASSWORD,
    });
    readerId = await seedVerifiedUser(dataSource, {
      email: readerEmail,
      username: `catalog_reader_${suffix}`,
      password: PASSWORD,
    });
    creatorId = await seedVerifiedUser(dataSource, {
      email: creatorEmail,
      username: `catalog_creator_${suffix}`,
      password: PASSWORD,
      isContentCreator: true,
    });

    await grantAttributesDirectly(dataSource, adminId, [
      ...Object.values(CATALOGS_ATTRIBUTES).map((entry) => entry.key),
      ...Object.values(COURSES_ATTRIBUTES).map((entry) => entry.key),
    ]);
    await grantAttributesDirectly(dataSource, readerId, [
      CATALOGS_ATTRIBUTES.read.key,
    ]);

    adminToken = await loginForToken(app, adminEmail, PASSWORD);
    readerToken = await loginForToken(app, readerEmail, PASSWORD);
    creatorToken = await loginForToken(app, creatorEmail, PASSWORD);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetCourseTables(dataSource);
    await clearAuthKeys();
    await clearCatalogKeys();
  });

  it('creates a nested tree and invalidates cached reads', async () => {
    const empty = await request(app.getHttpServer())
      .get('/catalogs')
      .expect(200);
    expect(empty.body.data.catalogs).toEqual([]);

    const parent = await createCatalog(app, adminToken, {
      name: 'Backend development',
      slug: 'backend-development',
      description: 'APIs, databases and server-side architecture.',
    });

    const child = await createCatalog(app, adminToken, {
      name: 'NestJS',
      slug: 'nestjs',
      parentId: parent.id,
    });

    const tree = await request(app.getHttpServer())
      .get('/catalogs')
      .expect(200);
    expect(tree.body.data.catalogs).toHaveLength(1);
    expect(tree.body.data.catalogs[0]).toMatchObject({
      id: parent.id,
      name: 'Backend development',
      children: [
        {
          id: child.id,
          name: 'NestJS',
          parentId: parent.id,
          children: [],
        },
      ],
    });

    await request(app.getHttpServer())
      .patch(`/admin/catalogs/${parent.id}`)
      .set(bearer(adminToken))
      .send({ name: 'Backend engineering' })
      .expect(200);

    const updated = await request(app.getHttpServer())
      .get('/catalogs')
      .expect(200);
    expect(updated.body.data.catalogs[0].name).toBe('Backend engineering');

    const flat = await request(app.getHttpServer())
      .get('/admin/catalogs')
      .set(bearer(adminToken))
      .expect(200);
    expect(flat.body.data.catalogs).toHaveLength(2);
    expect(
      flat.body.data.catalogs.map((entry: { slug: string }) => entry.slug),
    ).toEqual(['backend-development', 'nestjs']);
  });

  it('rejects cycles and deletion while children exist', async () => {
    const parent = await createCatalog(app, adminToken, {
      name: 'Parent',
      slug: 'parent-catalog',
    });
    const child = await createCatalog(app, adminToken, {
      name: 'Child',
      slug: 'child-catalog',
      parentId: parent.id,
    });

    const cycle = await request(app.getHttpServer())
      .patch(`/admin/catalogs/${parent.id}`)
      .set(bearer(adminToken))
      .send({ parentId: child.id })
      .expect(400);
    expect(cycle.body.error.code).toBe(CATALOG_ERRORS.catalogCycle);

    const self = await request(app.getHttpServer())
      .patch(`/admin/catalogs/${parent.id}`)
      .set(bearer(adminToken))
      .send({ parentId: parent.id })
      .expect(400);
    expect(self.body.error.code).toBe(CATALOG_ERRORS.catalogCycle);

    const hasChildren = await request(app.getHttpServer())
      .delete(`/admin/catalogs/${parent.id}`)
      .set(bearer(adminToken))
      .expect(409);
    expect(hasChildren.body.error.code).toBe(CATALOG_ERRORS.catalogHasChildren);

    await request(app.getHttpServer())
      .delete(`/admin/catalogs/${child.id}`)
      .set(bearer(adminToken))
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/admin/catalogs/${parent.id}`)
      .set(bearer(adminToken))
      .expect(200);

    const tree = await request(app.getHttpServer())
      .get('/catalogs')
      .expect(200);
    expect(tree.body.data.catalogs).toEqual([]);
  });

  it('enforces catalog capabilities and unique slugs', async () => {
    const creatorDenied = await request(app.getHttpServer())
      .post('/admin/catalogs')
      .set(bearer(creatorToken))
      .send({ name: 'Denied', slug: 'denied-catalog' })
      .expect(403);
    expect(creatorDenied.body.error.code).toBe(
      ATTRIBUTE_ERRORS.insufficientAttributes,
    );
    expect(creatorDenied.body.error.meta.required).toContain(
      CATALOGS_ATTRIBUTES.create.key,
    );

    const readerList = await request(app.getHttpServer())
      .get('/admin/catalogs')
      .set(bearer(readerToken))
      .expect(200);
    expect(readerList.body.data.catalogs).toEqual([]);

    await request(app.getHttpServer())
      .post('/admin/catalogs')
      .set(bearer(readerToken))
      .send({ name: 'Reader denied', slug: 'reader-denied' })
      .expect(403);

    await request(app.getHttpServer())
      .post('/admin/catalogs')
      .send({ name: 'Anonymous', slug: 'anonymous-catalog' })
      .expect(401);

    const created = await createCatalog(app, adminToken, {
      name: 'Unique',
      slug: 'unique-catalog',
    });
    expect(created.slug).toBe('unique-catalog');

    const duplicate = await request(app.getHttpServer())
      .post('/admin/catalogs')
      .set(bearer(adminToken))
      .send({ name: 'Duplicate', slug: 'unique-catalog' })
      .expect(409);
    expect(duplicate.body.error.code).toBe(CATALOG_ERRORS.catalogSlugTaken);

    for (const slug of ['ab', 'a'.repeat(121)]) {
      const invalidLength = await request(app.getHttpServer())
        .post('/admin/catalogs')
        .set(bearer(adminToken))
        .send({ name: 'Bad slug length', slug })
        .expect(400);
      expect(invalidLength.body.error.code).toBe('validation_failed');
    }
  });

  it('refuses to delete a catalog attached to an active course', async () => {
    const used = await createCatalog(app, adminToken, {
      name: 'Used catalog',
      slug: 'used-catalog',
    });

    const course = await request(app.getHttpServer())
      .post('/admin/courses')
      .set(bearer(adminToken))
      .send({
        ownerId: creatorId,
        title: 'Catalog integration course',
        slug: 'catalog-integration-course',
        catalogIds: [used.id],
      })
      .expect(201);

    const conflict = await request(app.getHttpServer())
      .delete(`/admin/catalogs/${used.id}`)
      .set(bearer(adminToken))
      .expect(409);
    expect(conflict.body.error.code).toBe(CATALOG_ERRORS.catalogInUse);

    await request(app.getHttpServer())
      .delete(`/admin/courses/${course.body.data.id}`)
      .set(bearer(adminToken))
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/admin/catalogs/${used.id}`)
      .set(bearer(adminToken))
      .expect(200);
  });
});

/** Creates a catalog through the admin API and returns its view. */
async function createCatalog(
  app: INestApplication<App>,
  token: string,
  payload: Record<string, unknown>,
): Promise<{ id: string; slug: string; [key: string]: unknown }> {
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
