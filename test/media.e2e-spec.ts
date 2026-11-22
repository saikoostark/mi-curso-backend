import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { MEDIA_ERRORS } from '../src/media/media.error-codes.js';
import { createE2eApp } from './setup/app.js';
import {
  bearer,
  loginForToken,
  seedVerifiedUser,
  truncateForAuthorization,
} from './setup/authorization.js';

const PASSWORD = 'Str0ngPassw';

describe('Media (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let ownerToken: string;
  let otherToken: string;
  let adminToken: string;

  const suffix = randomUUID().slice(0, 8);
  const ownerEmail = `media_owner_${suffix}@example.com`;
  const otherEmail = `media_other_${suffix}@example.com`;
  const adminEmail = `media_admin_${suffix}@example.com`;

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);

    await truncateForAuthorization(dataSource);
    await dataSource.query('TRUNCATE TABLE media_assets, audit_logs CASCADE');

    await seedVerifiedUser(dataSource, {
      email: ownerEmail,
      username: `media_owner_${suffix}`,
      password: PASSWORD,
    });
    await seedVerifiedUser(dataSource, {
      email: otherEmail,
      username: `media_other_${suffix}`,
      password: PASSWORD,
    });
    await seedVerifiedUser(dataSource, {
      email: adminEmail,
      username: `media_admin_${suffix}`,
      password: PASSWORD,
      isSuperuser: true,
    });

    ownerToken = await loginForToken(app, ownerEmail, PASSWORD);
    otherToken = await loginForToken(app, otherEmail, PASSWORD);
    adminToken = await loginForToken(app, adminEmail, PASSWORD);
  });

  afterAll(async () => {
    // The RabbitMQ publisher's amqplib connection can keep `app.close()` from
    // settling on this platform; bound the teardown so the suite completes.
    await Promise.race([
      app.close(),
      new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
    ]);
  }, 30_000);

  beforeEach(async () => {
    await dataSource.query('TRUNCATE TABLE media_assets, audit_logs CASCADE');
  });

  it('requires authentication on every media route', async () => {
    await request(app.getHttpServer())
      .post('/media/uploads')
      .send({
        kind: 'image',
        filename: 'a.png',
        mimeType: 'image/png',
        sizeBytes: 10,
      })
      .expect(401);
    await request(app.getHttpServer()).get('/media').expect(401);
    await request(app.getHttpServer())
      .get(`/media/${randomUUID()}`)
      .expect(401);
    await request(app.getHttpServer())
      .delete(`/media/${randomUUID()}`)
      .expect(401);
  });

  it('mints, uploads and completes a video asset (queued for transcode)', async () => {
    const minted = await request(app.getHttpServer())
      .post('/media/uploads')
      .set(bearer(ownerToken))
      .send({
        kind: 'video',
        filename: 'lecture one.MP4',
        mimeType: 'video/mp4',
        sizeBytes: 11,
      })
      .expect(201);

    expect(minted.body.data).toMatchObject({
      assetId: expect.any(String),
      uploadUrl: expect.stringContaining('/app/raw/'),
    });

    const body = Buffer.from('video-bytes');
    const put = await fetch(minted.body.data.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4' },
      body,
    });
    expect(put.status).toBe(200);

    const completed = await request(app.getHttpServer())
      .post(`/media/uploads/${minted.body.data.assetId}/complete`)
      .set(bearer(ownerToken))
      .expect(200);

    expect(completed.body.data).toMatchObject({
      id: minted.body.data.assetId,
      kind: 'video',
      status: 'uploaded',
      progress: 0,
      mimeType: 'video/mp4',
      sizeBytes: body.length,
      originalName: 'lecture one.MP4',
      playbackUrl: null,
    });
  });

  it('marks an image ready with a publicly fetchable URL', async () => {
    const minted = await request(app.getHttpServer())
      .post('/media/uploads')
      .set(bearer(ownerToken))
      .send({
        kind: 'image',
        filename: 'cover.png',
        mimeType: 'image/png',
        sizeBytes: 10,
      })
      .expect(201);

    const body = Buffer.from('png-bytes');
    const put = await fetch(minted.body.data.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body,
    });
    expect(put.status).toBe(200);

    const completed = await request(app.getHttpServer())
      .post(`/media/uploads/${minted.body.data.assetId}/complete`)
      .set(bearer(ownerToken))
      .expect(200);

    expect(completed.body.data).toMatchObject({
      kind: 'image',
      status: 'ready',
      progress: 100,
      publicUrl: expect.stringContaining('/raw/'),
    });

    const served = await fetch(completed.body.data.publicUrl);
    expect(served.status).toBe(200);
    expect(await served.text()).toBe('png-bytes');
  });

  it('rejects mismatched kind/mime and oversized uploads at mint time', async () => {
    const mismatch = await request(app.getHttpServer())
      .post('/media/uploads')
      .set(bearer(ownerToken))
      .send({
        kind: 'image',
        filename: 'x.png',
        mimeType: 'video/mp4',
        sizeBytes: 10,
      })
      .expect(415);
    expect(mismatch.body.error.code).toBe(MEDIA_ERRORS.unsupportedMediaType);

    const oversize = await request(app.getHttpServer())
      .post('/media/uploads')
      .set(bearer(ownerToken))
      .send({
        kind: 'image',
        filename: 'big.png',
        mimeType: 'image/png',
        sizeBytes: 11 * 1024 * 1024,
      })
      .expect(413);
    expect(oversize.body.error.code).toBe(MEDIA_ERRORS.mediaTooLarge);
    expect(oversize.body.error.meta).toMatchObject({ kind: 'image' });
  });

  it('refuses to complete an upload that never reached storage', async () => {
    const minted = await request(app.getHttpServer())
      .post('/media/uploads')
      .set(bearer(ownerToken))
      .send({
        kind: 'file',
        filename: 'notes.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 10,
      })
      .expect(201);

    const completed = await request(app.getHttpServer())
      .post(`/media/uploads/${minted.body.data.assetId}/complete`)
      .set(bearer(ownerToken))
      .expect(409);
    expect(completed.body.error.code).toBe(MEDIA_ERRORS.mediaNotUploaded);
  });

  it('lists the owner assets and enforces ownership on reads', async () => {
    const first = await mintComplete(
      app,
      ownerToken,
      'image',
      'a.png',
      'image/png',
      'aa',
    );
    const second = await mintComplete(
      app,
      ownerToken,
      'file',
      'b.pdf',
      'application/pdf',
      'bb',
    );

    const listed = await request(app.getHttpServer())
      .get('/media')
      .set(bearer(ownerToken))
      .expect(200);
    expect(listed.body.data.page).toHaveLength(2);
    expect(listed.body.data.pagination.total).toBe(2);
    expect(listed.body.data.page[0].id).toBe(second);
    expect(listed.body.data.page[1].id).toBe(first);

    await request(app.getHttpServer())
      .get(`/media/${first}`)
      .set(bearer(otherToken))
      .expect(403);

    const asAdmin = await request(app.getHttpServer())
      .get(`/media/${first}`)
      .set(bearer(adminToken))
      .expect(200);
    expect(asAdmin.body.data.id).toBe(first);

    const missing = await request(app.getHttpServer())
      .get(`/media/${randomUUID()}`)
      .set(bearer(ownerToken))
      .expect(404);
    expect(missing.body.error.code).toBe(MEDIA_ERRORS.mediaNotFound);

    await request(app.getHttpServer())
      .get('/media/not-a-uuid')
      .set(bearer(ownerToken))
      .expect(400);
  });

  it('deletes the row and the stored object', async () => {
    const assetId = await mintComplete(
      app,
      ownerToken,
      'image',
      'gone.png',
      'image/png',
      'bye',
    );

    const detail = await request(app.getHttpServer())
      .get(`/media/${assetId}`)
      .set(bearer(ownerToken))
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/media/${assetId}`)
      .set(bearer(otherToken))
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/media/${assetId}`)
      .set(bearer(ownerToken))
      .expect(200);

    await request(app.getHttpServer())
      .get(`/media/${assetId}`)
      .set(bearer(ownerToken))
      .expect(404);

    const served = await fetch(detail.body.data.publicUrl);
    expect(served.status).toBe(404);
  });
});

/** Mints, uploads and completes an asset, returning its id. */
async function mintComplete(
  app: INestApplication<App>,
  token: string,
  kind: string,
  filename: string,
  mimeType: string,
  body: string,
): Promise<string> {
  const minted = await request(app.getHttpServer())
    .post('/media/uploads')
    .set(bearer(token))
    .send({ kind, filename, mimeType, sizeBytes: body.length })
    .expect(201);

  const put = await fetch(minted.body.data.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body,
  });
  expect(put.status).toBe(200);

  const completed = await request(app.getHttpServer())
    .post(`/media/uploads/${minted.body.data.assetId}/complete`)
    .set(bearer(token))
    .expect(200);

  return completed.body.data.id;
}
