import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { COMMON_ERROR_CODES } from '../src/common/http/error-codes.js';
import { WALLET_ERRORS } from '../src/wallets/wallets.error-codes.js';
import { createE2eApp } from './setup/app.js';
import {
  bearer,
  grantAttributesDirectly,
  loginForToken,
  seedVerifiedUser,
  truncateForAuthorization,
} from './setup/authorization.js';
import { truncateForCommerce } from './setup/commerce.js';

const PASSWORD = 'Str0ngPassw';

describe('Wallet (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let learnerToken: string;
  let learnerId: string;
  let otherId: string;
  let plainToken: string;
  let walletAdminToken: string;

  const suffix = randomUUID().slice(0, 8);

  const credit = (
    userId: string,
    body: Record<string, unknown>,
    key?: string,
    token: string | null = walletAdminToken,
  ) => {
    const req = request(app.getHttpServer()).post(
      `/admin/wallets/${userId}/credits`,
    );
    if (token !== null) {
      req.set(bearer(token));
    }
    if (key !== undefined) {
      req.set('Idempotency-Key', key);
    }

    return req.send(body);
  };

  const scalar = async (
    sql: string,
    params: unknown[] = [],
  ): Promise<string> => {
    const rows = await dataSource.query<Record<string, string | null>[]>(
      sql,
      params,
    );
    const value = rows[0] ? Object.values(rows[0])[0] : undefined;
    if (value === undefined || value === null) {
      throw new Error(`scalar query returned no value: ${sql}`);
    }

    return String(value);
  };

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);

    await truncateForAuthorization(dataSource);
    await truncateForCommerce(dataSource);

    learnerId = await seedVerifiedUser(dataSource, {
      email: `wallet_learner_${suffix}@example.com`,
      username: `wallet_learner_${suffix}`,
      password: PASSWORD,
    });
    otherId = await seedVerifiedUser(dataSource, {
      email: `wallet_other_${suffix}@example.com`,
      username: `wallet_other_${suffix}`,
      password: PASSWORD,
    });
    await seedVerifiedUser(dataSource, {
      email: `wallet_plain_${suffix}@example.com`,
      username: `wallet_plain_${suffix}`,
      password: PASSWORD,
    });
    await seedVerifiedUser(dataSource, {
      email: `wallet_admin_${suffix}@example.com`,
      username: `wallet_admin_${suffix}`,
      password: PASSWORD,
    });
    const walletAdminId = await scalar(
      `SELECT "id" FROM "users" WHERE "username" = $1`,
      [`wallet_admin_${suffix}`],
    );
    await grantAttributesDirectly(dataSource, walletAdminId, [
      'wallets:read',
      'wallets:credit',
    ]);

    learnerToken = await loginForToken(
      app,
      `wallet_learner_${suffix}@example.com`,
      PASSWORD,
    );
    plainToken = await loginForToken(
      app,
      `wallet_plain_${suffix}@example.com`,
      PASSWORD,
    );
    walletAdminToken = await loginForToken(
      app,
      `wallet_admin_${suffix}@example.com`,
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
    await truncateForCommerce(dataSource);
  });

  it('requires authentication on learner and admin wallet routes', async () => {
    await request(app.getHttpServer()).get('/wallet').expect(401);
    await request(app.getHttpServer()).get('/wallet/transactions').expect(401);
    expect(
      await request(app.getHttpServer()).get(`/admin/wallets/${learnerId}`),
    ).toHaveProperty('status', 401);
    expect(
      await credit(
        otherId,
        { amountCents: '10', reason: 'no auth test' },
        'k',
        null,
      ),
    ).toHaveProperty('status', 401);
  });

  it('rejects admins without the wallet capabilities', async () => {
    await request(app.getHttpServer())
      .get(`/admin/wallets/${learnerId}`)
      .set(bearer(plainToken))
      .expect(403);
    await request(app.getHttpServer())
      .get('/admin/wallets')
      .set(bearer(plainToken))
      .expect(403);
    await credit(
      learnerId,
      { amountCents: '100', reason: 'unauthorized' },
      'plain-key',
      plainToken,
    ).expect(403);
  });

  it('lists funded wallets with search and whitelisted sorting', async () => {
    await request(app.getHttpServer()).get('/admin/wallets').expect(401);

    await credit(
      learnerId,
      { amountCents: '50000', reason: 'list first' },
      `list-${suffix}-a`,
    ).expect(201);
    await credit(
      otherId,
      { amountCents: '100000', reason: 'list second' },
      `list-${suffix}-b`,
    ).expect(201);

    const all = await request(app.getHttpServer())
      .get('/admin/wallets')
      .set(bearer(walletAdminToken))
      .expect(200);
    expect(all.body.data.pagination.total).toBe(2);
    // Default sort: newest wallet first, so the second credit leads.
    expect(all.body.data.page[0]).toMatchObject({
      userId: otherId,
      email: `wallet_other_${suffix}@example.com`,
      username: `wallet_other_${suffix}`,
      currency: 'USD',
      balanceCents: '100000',
    });
    expect(all.body.data.page[0].walletId).toEqual(expect.any(String));
    expect(all.body.data.page[0].createdAt).toEqual(expect.any(String));

    // Search is case-insensitive and treats `_` literally.
    const searched = await request(app.getHttpServer())
      .get('/admin/wallets')
      .query({ search: 'WALLET_LEARNER_' })
      .set(bearer(walletAdminToken))
      .expect(200);
    expect(
      searched.body.data.page.map((row: { userId: string }) => row.userId),
    ).toEqual([learnerId]);

    const byBalance = await request(app.getHttpServer())
      .get('/admin/wallets')
      .query({ sort: 'balance', order: 'asc' })
      .set(bearer(walletAdminToken))
      .expect(200);
    expect(
      byBalance.body.data.page.map((row: { userId: string }) => row.userId),
    ).toEqual([learnerId, otherId]);

    await request(app.getHttpServer())
      .get('/admin/wallets')
      .query({ sort: 'nope' })
      .set(bearer(walletAdminToken))
      .expect(400);
  });

  it('reads an unfunded wallet as zero without provisioning rows', async () => {
    const response = await request(app.getHttpServer())
      .get('/wallet')
      .set(bearer(learnerToken))
      .expect(200);

    expect(response.body.data).toEqual({
      walletId: null,
      userId: learnerId,
      currency: 'USD',
      balanceCents: '0',
    });
    expect(await scalar('SELECT count(*)::text FROM "wallets"')).toBe('0');

    const adminRead = await request(app.getHttpServer())
      .get(`/admin/wallets/${learnerId}`)
      .set(bearer(walletAdminToken))
      .expect(200);
    expect(adminRead.body.data.balanceCents).toBe('0');
  });

  it('credits a wallet through a balanced journal entry', async () => {
    const response = await credit(
      learnerId,
      { amountCents: '50000', reason: 'welcome bonus' },
      `credit-${suffix}-1`,
    ).expect(201);

    expect(response.body.data).toMatchObject({
      topup: {
        status: 'credited',
        source: 'admin_manual',
        amountCents: '50000',
        currency: 'USD',
        targetUserId: learnerId,
        idempotencyKey: `credit-${suffix}-1`,
        creditedTransactionId: expect.any(String),
      },
      wallet: { balanceCents: '50000', walletId: expect.any(String) },
      replayed: false,
    });

    const txId = response.body.data.topup.creditedTransactionId as string;
    expect(
      await scalar(
        'SELECT count(*)::text FROM "ledger_transactions" WHERE "id" = $1 AND "kind" = $2',
        [txId, 'wallet_credit'],
      ),
    ).toBe('1');
    expect(
      await scalar(
        'SELECT count(*)::text FROM "ledger_postings" WHERE "transactionId" = $1',
        [txId],
      ),
    ).toBe('2');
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
         WHERE p."transactionId" = $1 AND a."systemCode" = 'system:funding'`,
        [txId],
      ),
    ).toBe('-50000');
    expect(
      await scalar(
        'SELECT "creditedTransactionId"::text FROM "wallet_topups" WHERE "id" = $1',
        [response.body.data.topup.id],
      ),
    ).toBe(txId);
  });

  it('shows the credit in the learner journal', async () => {
    await credit(
      learnerId,
      { amountCents: '50000', reason: 'welcome bonus' },
      `credit-${suffix}-journal`,
    ).expect(201);

    const response = await request(app.getHttpServer())
      .get('/wallet/transactions')
      .set(bearer(learnerToken))
      .expect(200);

    expect(response.body.data.pagination.total).toBe(1);
    expect(response.body.data.page[0]).toMatchObject({
      kind: 'wallet_credit',
      amountCents: '50000',
      currency: 'USD',
      description: 'welcome bonus',
    });
  });

  it('replays a duplicate idempotency key without a second credit', async () => {
    const body = { amountCents: '50000', reason: 'welcome bonus' };
    const first = await credit(learnerId, body, `credit-${suffix}-dup`).expect(
      201,
    );
    const replay = await credit(learnerId, body, `credit-${suffix}-dup`).expect(
      201,
    );

    expect(replay.body.data.replayed).toBe(true);
    expect(replay.body.data.topup.id).toBe(first.body.data.topup.id);
    expect(replay.body.data.wallet.balanceCents).toBe('50000');
    expect(await scalar('SELECT count(*)::text FROM "wallet_topups"')).toBe(
      '1',
    );
    expect(
      await scalar('SELECT count(*)::text FROM "ledger_transactions"'),
    ).toBe('1');
  });

  it('rejects a reused key with different amount or target', async () => {
    await credit(
      learnerId,
      { amountCents: '50000', reason: 'welcome bonus' },
      `credit-${suffix}-reuse`,
    ).expect(201);

    const otherAmount = await credit(
      learnerId,
      { amountCents: '25000', reason: 'welcome bonus' },
      `credit-${suffix}-reuse`,
    ).expect(409);
    expect(otherAmount.body.error.code).toBe(
      COMMON_ERROR_CODES.idempotencyKeyReused,
    );

    const otherTarget = await credit(
      otherId,
      { amountCents: '50000', reason: 'welcome bonus' },
      `credit-${suffix}-reuse`,
    ).expect(409);
    expect(otherTarget.body.error.code).toBe(
      COMMON_ERROR_CODES.idempotencyKeyReused,
    );

    expect(
      await scalar(
        'SELECT "balanceCents"::text FROM "wallets" WHERE "userId" = $1',
        [learnerId],
      ),
    ).toBe('50000');
    expect(await scalar('SELECT count(*)::text FROM "wallets"')).toBe('1');
  });

  it('concurrent credits with one key produce one settlement', async () => {
    const body = { amountCents: '50000', reason: 'race credit' };
    const responses = await Promise.all([
      credit(learnerId, body, `credit-${suffix}-race`),
      credit(learnerId, body, `credit-${suffix}-race`),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(201);
      expect(response.body.data.wallet.balanceCents).toBe('50000');
    }
    expect(responses.map((r) => String(r.body.data.replayed)).sort()).toEqual([
      'false',
      'true',
    ]);
    expect(await scalar('SELECT count(*)::text FROM "wallet_topups"')).toBe(
      '1',
    );
  });

  it('requires a well-formed Idempotency-Key header', async () => {
    const missing = await credit(
      learnerId,
      { amountCents: '100', reason: 'key tests' },
      undefined,
    ).expect(400);
    expect(missing.body.error.code).toBe(COMMON_ERROR_CODES.badRequest);

    await credit(
      learnerId,
      { amountCents: '100', reason: 'key tests' },
      'bad key with spaces',
    ).expect(400);
  });

  it('rejects malformed or out-of-range credit amounts', async () => {
    for (const amountCents of ['0', '-5', 'abc', '1e3', '100000000001']) {
      const response = await credit(
        learnerId,
        { amountCents, reason: 'amount tests' },
        `amount-${suffix}-${amountCents.replace(/[^a-z0-9]/gi, '_')}`,
      ).expect(400);
      expect(response.body.error.code).toBe(WALLET_ERRORS.invalidCreditAmount);
    }

    expect(await scalar('SELECT count(*)::text FROM "wallets"')).toBe('0');
  });

  it('rejects crediting an unknown user', async () => {
    const response = await credit(
      randomUUID(),
      { amountCents: '100', reason: 'ghost user' },
      `ghost-${suffix}`,
    ).expect(404);
    expect(response.body.error.code).toBe(WALLET_ERRORS.creditTargetNotFound);
  });

  it('stacks credits and lists them newest first', async () => {
    await credit(
      learnerId,
      { amountCents: '50000', reason: 'first' },
      `stack-${suffix}-1`,
    ).expect(201);
    await credit(
      learnerId,
      { amountCents: '25000', reason: 'second' },
      `stack-${suffix}-2`,
    ).expect(201);

    const wallet = await request(app.getHttpServer())
      .get('/wallet')
      .set(bearer(learnerToken))
      .expect(200);
    expect(wallet.body.data.balanceCents).toBe('75000');

    const page = await request(app.getHttpServer())
      .get('/wallet/transactions?limit=1')
      .set(bearer(learnerToken))
      .expect(200);
    expect(page.body.data.pagination.total).toBe(2);
    expect(page.body.data.page).toHaveLength(1);
    expect(page.body.data.page[0].description).toBe('second');
  });

  it('enforces ledger invariants in the database', async () => {
    await credit(
      learnerId,
      { amountCents: '50000', reason: 'invariant base' },
      `invariant-${suffix}`,
    ).expect(201);

    await expect(
      dataSource.query(
        'UPDATE "ledger_postings" SET "amountCents" = 1 WHERE "amountCents" > 0',
      ),
    ).rejects.toThrow(/append-only/);
    await expect(
      dataSource.query('DELETE FROM "ledger_transactions"'),
    ).rejects.toThrow(/append-only/);

    // An unbalanced journal entry fails when its transaction commits.
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query(
        `INSERT INTO "ledger_transactions" ("kind", "description") VALUES ('wallet_credit', 'unbalanced probe') RETURNING "id"`,
      );
      const [tx] = await runner.query(
        `SELECT "id" FROM "ledger_transactions" WHERE "description" = 'unbalanced probe'`,
      );
      await runner.query(
        `INSERT INTO "ledger_postings" ("transactionId", "accountId", "amountCents", "currency")
         SELECT $1, a."id", v."amount", 'USD'
         FROM (VALUES (100::bigint, 'system:funding'), (-50::bigint, 'system:course_revenue')) AS v("amount", "code")
         JOIN "ledger_accounts" a ON a."systemCode" = v."code"`,
        [tx.id],
      );
      await expect(runner.commitTransaction()).rejects.toThrow(/net to zero/);
    } finally {
      await runner.release();
    }

    // Rewriting the cached balance without postings fails reconciliation.
    await expect(
      dataSource.query(
        'UPDATE "wallets" SET "balanceCents" = 999 WHERE "userId" = $1',
        [learnerId],
      ),
    ).rejects.toThrow(/journal/);
    await expect(
      dataSource.query(
        'UPDATE "wallets" SET "balanceCents" = -1 WHERE "userId" = $1',
        [learnerId],
      ),
    ).rejects.toThrow();

    expect(
      await scalar(
        'SELECT "balanceCents"::text FROM "wallets" WHERE "userId" = $1',
        [learnerId],
      ),
    ).toBe('50000');
  });
});
