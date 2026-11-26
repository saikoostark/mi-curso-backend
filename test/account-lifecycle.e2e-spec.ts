import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { PASSWORD_ERRORS } from '../src/identity/password/password.error-codes.js';
import { TOKEN_ERRORS } from '../src/identity/token/token.error-codes.js';
import { createE2eApp } from './setup/app.js';
import {
  bearer,
  loginForToken,
  seedVerifiedUser,
  truncateForAuthorization,
} from './setup/authorization.js';
import { clearAuthKeys } from './setup/redis.js';
import { extractToken, findLatestEmail } from './setup/outbox.js';

const PASSWORD = 'Str0ngPassw';
const NEW_PASSWORD = 'N3wStr0ngPassw';

/**
 * Gap coverage for the account-lifecycle audit: visibility of a deleted
 * creator's data, whole-fleet session invalidation on password change, the
 * password rules enforced by the change route, and reset-link edge cases.
 * Unit specs cover the service branches; this exercises the HTTP surface.
 */
describe('Account lifecycle gaps (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  const runTag = randomUUID().slice(0, 6);

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);
    await truncateForAuthorization(dataSource);
    await resetCourseTables(dataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetCourseTables(dataSource);
    await clearAuthKeys();
  });

  /** Unique email/username pair for one seeded account. */
  function uniqueIdentity(prefix: string): {
    email: string;
    username: string;
  } {
    const tag = `${prefix}-${runTag}-${randomUUID().slice(0, 6)}`;
    return {
      email: `${tag}@example.com`,
      username: `u_${tag.replace(/-/g, '_')}`,
    };
  }

  /** Seeds a verified regular account. */
  async function seedUser(
    overrides: {
      isSuperuser?: boolean;
    } = {},
  ): Promise<{ id: string; email: string; username: string }> {
    const identity = uniqueIdentity('gap');
    const id = await seedVerifiedUser(dataSource, {
      ...identity,
      password: PASSWORD,
      ...overrides,
    });
    return { id, ...identity };
  }

  /** Logs in on a dedicated cookie jar, keeping agent + access token. */
  async function loginAgent(
    email: string,
  ): Promise<{ agent: request.Agent; token: string }> {
    const agent = request.agent(app.getHttpServer());
    const response = await agent
      .post('/auth/login')
      .send({ identifier: email, password: PASSWORD })
      .expect(200);
    return { agent, token: response.body.data.accessToken as string };
  }

  it("hides a deleted creator's courses from public discovery", async () => {
    const creator = await seedUser();
    const token = await loginForToken(app, creator.email, PASSWORD);

    const created = await request(app.getHttpServer())
      .post('/courses')
      .set(bearer(token))
      .send({ title: 'Ghost course', slug: `ghost-${runTag}` })
      .expect(201);
    const courseId = created.body.data.id as string;
    await request(app.getHttpServer())
      .patch(`/courses/${courseId}`)
      .set(bearer(token))
      .send({ status: 'published' })
      .expect(200);

    // Sanity: published and publicly reachable while the creator lives.
    const before = await request(app.getHttpServer())
      .get('/courses')
      .expect(200);
    expect(
      before.body.data.page.map((row: { id: string }) => row.id),
    ).toContain(courseId);

    // The creator deletes their own account (password-gated self-service).
    await request(app.getHttpServer())
      .post('/auth/delete-account')
      .set(bearer(token))
      .send({ password: PASSWORD, confirm: true })
      .expect(200);

    // Discovery must not serve content of a deleted account...
    const after = await request(app.getHttpServer())
      .get('/courses')
      .expect(200);
    expect(
      after.body.data.page.map((row: { id: string }) => row.id),
    ).not.toContain(courseId);

    // ...including by id and by search.
    await request(app.getHttpServer()).get(`/courses/${courseId}`).expect(404);
    const search = await request(app.getHttpServer())
      .get('/courses')
      .query({ search: 'ghost course' })
      .expect(200);
    expect(
      search.body.data.page.map((row: { id: string }) => row.id),
    ).not.toContain(courseId);

    // The deleted creator is also unreachable through admin reads.
    const root = await seedUser({ isSuperuser: true });
    const rootToken = await loginForToken(app, root.email, PASSWORD);
    const listed = await request(app.getHttpServer())
      .get('/users')
      .set(bearer(rootToken))
      .query({ search: creator.username })
      .expect(200);
    expect(listed.body.data.page).toHaveLength(0);
    await request(app.getHttpServer())
      .get(`/users/${creator.id}`)
      .set(bearer(rootToken))
      .expect(404);
  });

  it('revokes access AND refresh tokens on every device after a password change', async () => {
    const user = await seedUser();
    const first = await loginAgent(user.email);
    const second = await loginAgent(user.email);

    await request(app.getHttpServer())
      .patch('/auth/password')
      .set(bearer(first.token))
      .send({
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
        passwordConfirm: NEW_PASSWORD,
      })
      .expect(200);

    // Both devices lose both credentials immediately.
    for (const device of [first, second]) {
      await request(app.getHttpServer())
        .get('/auth/me')
        .set(bearer(device.token))
        .expect(401);
      await device.agent.post('/auth/refresh').expect(401);
    }

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ identifier: user.email, password: PASSWORD })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ identifier: user.email, password: NEW_PASSWORD })
      .expect(200);
  });

  it('rejects weak, mismatched and identifier-bearing new passwords before changing anything', async () => {
    const user = await seedUser();
    const token = await loginForToken(app, user.email, PASSWORD);

    const tooShort = await request(app.getHttpServer())
      .patch('/auth/password')
      .set(bearer(token))
      .send({
        currentPassword: PASSWORD,
        newPassword: 'Sh0rt!',
        passwordConfirm: 'Sh0rt!',
      })
      .expect(400);
    expect(tooShort.body.error.code).toBe('validation_failed');

    const mismatched = await request(app.getHttpServer())
      .patch('/auth/password')
      .set(bearer(token))
      .send({
        currentPassword: PASSWORD,
        newPassword: 'V3ryGoodPass',
        passwordConfirm: 'V3ryGoodPas5',
      })
      .expect(400);
    expect(mismatched.body.error.code).toBe(PASSWORD_ERRORS.passwordMismatch);

    // Same policy as registration: the username must not be contained.
    const containsUsername = await request(app.getHttpServer())
      .patch('/auth/password')
      .set(bearer(token))
      .send({
        currentPassword: PASSWORD,
        newPassword: `Hi${user.username}1A`,
        passwordConfirm: `Hi${user.username}1A`,
      })
      .expect(400);
    expect(containsUsername.body.error.code).toBe(
      PASSWORD_ERRORS.passwordPolicy,
    );

    // Old password still works — nothing changed on the failed attempts.
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ identifier: user.email, password: PASSWORD })
      .expect(200);
  });

  it('reset-password rejects unknown tokens and kills the pre-reset session', async () => {
    const user = await seedUser();
    const agent = request.agent(app.getHttpServer());
    const login = await agent
      .post('/auth/login')
      .send({ identifier: user.email, password: PASSWORD })
      .expect(200);
    const accessToken = login.body.data.accessToken as string;

    const unknown = await request(app.getHttpServer())
      .post('/auth/reset-password')
      .send({
        token: 'never-issued-token',
        newPassword: NEW_PASSWORD,
        passwordConfirm: NEW_PASSWORD,
      })
      .expect(400);
    expect(unknown.body.error.code).toBe(TOKEN_ERRORS.invalidToken);

    await request(app.getHttpServer())
      .post('/auth/forgot-password')
      .send({ identifier: user.email })
      .expect(200);
    const message = await findLatestEmail(user.email);
    expect(message.subject).toBe('Reset your password');
    await request(app.getHttpServer())
      .post('/auth/reset-password')
      .send({
        token: extractToken(message.text),
        newPassword: NEW_PASSWORD,
        passwordConfirm: NEW_PASSWORD,
      })
      .expect(200);

    // The session that existed before the reset is revoked (both tokens).
    await request(app.getHttpServer())
      .get('/auth/me')
      .set(bearer(accessToken))
      .expect(401);
    await agent.post('/auth/refresh').expect(401);

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ identifier: user.email, password: PASSWORD })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ identifier: user.email, password: NEW_PASSWORD })
      .expect(200);
  });
});

/** Truncates course tables without touching seeded accounts. */
async function resetCourseTables(ds: DataSource): Promise<void> {
  await ds.query(
    'TRUNCATE TABLE lessons, course_sections, course_catalogs, courses, catalogs CASCADE',
  );
}
