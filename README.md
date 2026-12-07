# MiCurso — Backend

HTTP API and background worker for **MiCurso**, a courses/e-learning platform: accounts
and sessions, attribute-based administration, courses and curricula, media uploads with
HLS transcoding, enrollments, and a wallet-backed purchase/refund flow.

The web client lives in a separate repository:
**[saikoostark/mi-curso-frontend](https://github.com/saikoostark/mi-curso-frontend)**.
It is a browser-only Next.js app — this API is the only source of data, and the browser
calls it directly (CORS + credentials), so nothing here proxies for a server render.

**Stack:** Node.js 24 · TypeScript (ESM, `.js` specifiers) · NestJS 12 · PostgreSQL 18 +
TypeORM (migrations only) · Redis 8 · RabbitMQ + SeaweedFS + ffmpeg for media · Swagger ·
Vitest · oxlint.

---

## What it provides

| Area | Highlights |
| --- | --- |
| Identity | Registration with email verification, login by email or username, 15-minute JWT access tokens, 30-day rotating refresh cookies, refresh-reuse detection, session listing/revocation, logout current/others/all, profile editing, password change, two-sided email change, self-deletion and self-recovery. |
| Authorization | Concrete `module:action` attributes (24 of them) granted directly or through groups, enforced by per-route capability guards; superusers hold the whole catalog. |
| Administration | Users (create/read/update/soft-delete/restore/grant/revoke), groups, courses, catalogs, wallets, purchases, attribute catalog and the audit trail. |
| Courses | Draft → published → archived lifecycle, slug uniqueness among live rows, visibility, price in USD cents, catalog attachments, owner-scoped self-service management and an admin surface. |
| Catalogs | Nested tree with cycle protection, cascade-safe deletion rules and a Redis-cached public tree. |
| Curriculum | Ordered sections and lessons, reorder-by-full-replacement, preview flags, per-viewer video access state. |
| Enrollments | Entitlement reads for "My Learning"; every write flows through commerce. |
| Media | Presigned direct-to-storage uploads, per-kind size/MIME caps, transcode job publishing, progress polling, HLS playback URLs. |
| Wallets | Append-only double-entry ledger with database-enforced invariants, admin credits, idempotent commands. |
| Commerce | Paid and free course acquisition with wallet debit, purchase history, admin refunds, idempotency keys. |
| Operations | Liveness/readiness/metrics, structured logging with redaction, audit trail for every mutating request, rate limiting, graceful shutdown, Swagger UI. |

---

## How it works

### Request lifecycle

Every controller result is wrapped by `ApiResponseInterceptor` into
`{ success: true, data }`; paged endpoints put the list in `data.page` with a
`data.pagination` block. Failures are normalized by `ApiExceptionFilter` into
`{ success: false, error: { code, message, details?, meta? } }`. Error codes are typed
constants owned by the module that raises them (`AUTH_ERRORS`, `COURSE_ERRORS`,
`wallet_*`, …) and are stable public contract. Validation and errors look identical in
production and tests because `configureApp()` (cookie parser, `TRUST_PROXY`, validation
pipe) is shared by `main.ts` and the e2e harness.

`/health`, `/ready`, `/metrics` and `/` opt out of the envelope.

### Authentication

- Access tokens: JWTs (15 min) with `sub`, `jti`, `iatMs`, `iss`/`aud` and a `kid`
  derived from the secret hash. Meant for client memory, never storage.
- Refresh tokens: opaque, SHA-256-hashed in `refresh_tokens`, delivered as an
  `httpOnly`, `SameSite=Strict` cookie scoped to `/auth` (`Secure` in production),
  rotated on every use. Reuse of a rotated token is treated as theft and revokes every
  session of that account.
- Revocation has two layers: a Redis ZSET denylist keyed by `jti`, and a
  `auth:revoked-before:<userId>` watermark that invalidates all sessions. The watermark
  compares millisecond `iatMs`, so a token minted in the same second as a logout still
  dies while a fresh login survives.
- Passwords: scrypt (`scrypt$N$r$p$salt$hash`), ≥10 chars with upper/lower/digit and no
  email/username substring. Unknown accounts still pay the hashing cost, keeping login
  timing flat.
- Sessions: capped by `MAX_ACTIVE_SESSIONS` (default 10, oldest revoked first).
  Rows older than their TTL are pruned by an interval cleanup job.

### Authorization

Attributes are concrete keys such as `users:read` or `purchases:refund`. Each owning
module exports its manifest; the effective set is direct grants ∪ grants of joined
groups, and superusers hold everything. Enforcement has three shapes:

1. **Access** — one `JwtAuthGuard` per controller plus a named capability guard per route
   (`CanUpdateUsers`, `CanRefundPurchases`, …). A missing grant is `403
   insufficient_attributes` with `meta.required`.
2. **Delegation** — services check that you can only grant/attach what you already hold.
   Revokes and removals are exempt, so nobody escalates by reassigning.
3. **Targeted policies** — superuser protection and similar rules run inside the flow
   once the target row is loaded; guards never see loaded state.

### Money

Wallet balances are cached projections of an append-only journal, and the database is
the authority: triggers reject updates/deletes on transactions and postings, and deferred
constraints enforce net-zero transactions, single currency and
balance-equals-journal at commit. Amounts cross JSON as decimal strings and all
arithmetic is `BigInt` on cents. Commands require an `Idempotency-Key`; replays return
the original outcome with `replayed: true`, and reusing a key with different parameters
answers `409 idempotency_key_reused`.

`CommerceService` is the only writer of `enrollments`: it locks course → enrollment →
wallet on purchase and purchase → wallet/enrollment → course on refund, so paid and free
acquisition share one path and refunds restore the buyer's balance, revoke the
enrollment and decrement the denormalized `enrollmentCount`.

### Media pipeline

1. `POST /media/uploads` mints a presigned PUT against SeaweedFS and records a `pending`
   asset (keys are server-generated: `raw/<uuid>.<ext>`).
2. The client uploads bytes **directly to storage** — they never pass through the API.
3. `POST /media/uploads/:id/complete` verifies the object with a HEAD, marks images/files
   `ready`, and publishes `media.video.uploaded` for videos.
4. The separate worker process consumes the durable `media.transcode` queue, runs ffmpeg
   into a 144p–4K ABR ladder (4-second aligned segments, `master.m3u8` plus one
   `stream_<n>/index.m3u8` per rung capped at the source height), uploads
   `hls/<assetId>/…` back, and
   advances `status`/`progress` so the client can poll `GET /media/:id`.

The worker must run from the compiled build (`node dist/worker`): Nest's DI relies on
`design:paramtypes` metadata that esbuild/`tsx` silently drops.

### Caching, rate limiting, audit

- `CacheService` is a port bound to the Redis adapter; only that adapter imports
  node-redis. The public catalog tree is cached for 5 minutes and invalidated on every
  catalog mutation — cache failures never fail a read.
- `RateLimiter` is a port with a fixed-window Redis adapter. Flow-specific limits include
  login 5/15 min per identifier and 20/15 min per IP, register 5/h per IP,
  forgot-password/resend/email-change 3/h per identifier plus 10/h per IP, and audit reads
  60/min per actor.
- A global interceptor records every mutating request (route pattern, actor, target, IP,
  user agent, status, outcome) — never bodies, query strings or cookies — and rows expire
  after `AUDIT_LOG_RETENTION_DAYS`.

---

## Requirements

- **Node.js 24+** (the project uses `node --env-file`, `node:process#loadEnvFile`, and
  native TypeScript support in tooling)
- **PostgreSQL 18**
- **Redis 8**
- Only for media features: **SeaweedFS** (S3 gateway + filer), **RabbitMQ 4.x** and
  **ffmpeg/ffprobe** on `PATH`

The API starts without the media stack; uploads and transcoding need it.

## Setup

### 1. Install

```bash
git clone https://github.com/saikoostark/mi-curso-backend.git
cd mi-curso-backend
npm install
```

### 2. Create the databases

Nothing creates databases for you:

```bash
createdb micurso_dev
createdb micurso_test     # disposable, used only by e2e
```

Redis needs no setup beyond being reachable; the app uses logical DB `/0` and the tests
`/1`.

### 3. Configure

```bash
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
```

The template documents every variable. Minimum:

```dotenv
DATABASE_URL=postgres://postgres:postgres@localhost:5432/micurso_dev
DATABASE_URL_TEST=postgres://postgres:postgres@localhost:5432/micurso_test
REDIS_URL=redis://localhost:6379/0
REDIS_URL_TEST=redis://localhost:6379/1
JWT_SECRET=<48 random bytes, hex>
APP_URL=http://localhost:3001
```

Generate a secret:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

`DATABASE_URL_TEST` and `REDIS_URL_TEST` must be **distinct** from the development
targets — the e2e setup truncates data and clears keys, and refuses to run otherwise.

`APP_URL` is the URL composed into verification, reset and approval links. Point it at
the frontend (`http://localhost:3001` in development), which serves those routes.

### 4. Apply migrations

```bash
npm run db:migration:run
```

Migrations create the schema, seed the attribute catalog and install the search indexes.
`synchronize` is always off — the schema changes only through migrations.

### 5. Bootstrap a superuser

```bash
npm run build && npm run create-superuser
```

Interactive; it validates the same password policy as registration and creates a
verified superuser. To script it, pipe one answer per line: username, email, password,
confirmation. It runs from the compiled build because Nest DI cannot go through
`tsx`/esbuild.

### 6. Start the API

```bash
npm run start:dev
```

Listens on `PORT` (default `3000`):

- Swagger UI — <http://localhost:3000/docs> (OpenAPI JSON at `/docs-json`)
- Health — `/health`, readiness — `/ready`, metrics — `/metrics`

### 7. Start the transcode worker (media only)

```bash
npm run build
npm run start:worker        # or npm run start:worker:dev for watch mode
```

### Frontend integration

Run the frontend (**[mi-curso-frontend](https://github.com/saikoostark/mi-curso-frontend)**)
against this API:

```dotenv
# frontend .env.local
NEXT_PUBLIC_API_URL=http://localhost:3000
```

```dotenv
# this project's .env
CORS_ORIGINS=http://localhost:3001
APP_URL=http://localhost:3001
```

The frontend sends the refresh cookie with `credentials: 'include'`, so the origin must
be explicit — `*` is rejected at boot.

---

## Environment variables

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Yes | — | Application PostgreSQL connection |
| `DATABASE_URL_TEST` | E2E | — | Dedicated test database; must differ from the above |
| `REDIS_URL` | Yes | — | App Redis URL incl. logical DB and optional password |
| `REDIS_URL_TEST` | E2E | — | Disposable Redis logical DB |
| `JWT_SECRET` | Yes | — | Access-token signing secret |
| `JWT_SECRET_PREVIOUS` | No | — | Accepted during secret rotation |
| `JWT_ISSUER` / `JWT_AUDIENCE` | No | `micurso` / `micurso-api` | Token claims |
| `MAX_ACTIVE_SESSIONS` | No | `10` | Refresh sessions per account |
| `CORS_ORIGINS` | No | — | Comma-separated browser allowlist; `*` rejected |
| `APP_URL` | Yes | — | Base URL for links inside emails |
| `PORT` | No | `3000` | HTTP port |
| `EMAIL_OUTBOX_DIR` | No | `var/email-outbox` | File-based development mail outbox |
| `TRUST_PROXY` | No | — | Express trust-proxy; only behind a known proxy |
| `AUTH_DENYLIST_MAX_SIZE` | No | `100000` | Live denylist entry cap |
| `AUTH_CLEANUP_INTERVAL_MS` | No | `300000` | Cleanup sweep interval |
| `AUDIT_LOG_RETENTION_DAYS` | No | `365` | Audit retention |
| `METRICS_TOKEN` | No | — | Bearer token required by `/metrics` when set |
| `SEAWEEDFS_S3_ENDPOINT` | Media | — | SeaweedFS S3 gateway |
| `SEAWEEDFS_S3_ACCESS_KEY` / `_SECRET_KEY` | Media | — | S3 credentials |
| `SEAWEEDFS_S3_REGION` | Media | — | Ignored by SeaweedFS, required by the SDK |
| `SEAWEEDFS_BUCKET` | Media | — | Bucket for `raw/` and `hls/` |
| `SEAWEEDFS_PUBLIC_BASE_URL` | Media | — | Public filer base for playback/download URLs |
| `RABBITMQ_URL` | Media | — | AMQP URL for the transcode queue |
| `MEDIA_UPLOAD_URL_TTL_SECONDS` | No | `900` | Presigned PUT lifetime |
| `MEDIA_MAX_VIDEO_BYTES` / `_IMAGE_BYTES` / `_FILE_BYTES` | No | 2 GiB / 10 MiB / 1 GiB | Per-kind upload caps |
| `HLS_TMP_DIR` | No | `var/hls-tmp` | Worker scratch directory |
| `FFMPEG_PATH` / `FFPROBE_PATH` | No | `ffmpeg` / `ffprobe` | Tool paths |

Redis credentials belong in the URL: `redis://:password@localhost:6379/0`.

---

## Commands

| Command | Description |
| --- | --- |
| `npm run start:dev` | Watch mode (API) |
| `npm run start` | Start without watch |
| `npm run build` | Compile to `dist/` |
| `npm run start:prod` | Run the compiled API |
| `npm run start:worker` / `start:worker:dev` | Transcode worker (compiled / watch) |
| `npm run lint` | Type-aware oxlint |
| `npm run format` | Prettier over `src/` and `test/` |
| `npm test` / `test:watch` / `test:cov` | Unit tests |
| `npm run test:e2e` | End-to-end suite (needs `.env`, Postgres, Redis) |
| `npm run db:migration:run` / `revert` | Apply / revert migrations |
| `npm run db:migration:create -- <path>` | Empty migration |
| `npm run db:migration:generate -- <path>` | Diff entities against the DB |
| `npm run db:migration:attributes -- <path>` | Attribute-catalog seed migration |
| `npm run create-superuser` | Bootstrap a verified superuser |

Single tests:

```bash
npx vitest run src/media/media.service.spec.ts
npx vitest run --config ./vitest.config.e2e.ts test/commerce.e2e-spec.ts
```

There is no separate typecheck script; `npm run build` and the type-aware lint are the
checks.

---

## API surface

### Envelopes

```json
{ "success": true, "data": {} }
```

```json
{
  "success": true,
  "data": {
    "page": [],
    "pagination": { "page": 1, "limit": 25, "total": 0, "totalPages": 0, "hasNext": false, "hasPrevious": false }
  }
}
```

```json
{ "success": false, "error": { "code": "insufficient_funds", "message": "…", "meta": { "requiredCents": "1000", "balanceCents": "0" } } }
```

### Routes (grouped)

| Group | Routes |
| --- | --- |
| Auth | `POST /auth/register`, `GET /auth/verify-email`, `POST /auth/resend-verification`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout/current`, `POST /auth/logout/others`, `GET /auth/sessions`, `DELETE /auth/sessions/:id`, `GET|PATCH /auth/me`, `PATCH /auth/password`, `POST /auth/delete-account`, `GET|POST|DELETE /auth/email`, `GET|POST /auth/email/approve`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `POST /auth/recover-account`, `POST /auth/recover-account/approve` |
| Catalog | `GET /catalogs` (public, cached tree) |
| Courses | `GET /courses/:id` (optional bearer), `GET /courses/mine`, `POST /courses`, `PATCH|DELETE /courses/:id` |
| Curriculum | `GET /courses/:courseId/curriculum`, `POST /courses/:courseId/sections`, `PUT /courses/:courseId/sections/order`, `PATCH|DELETE /courses/:courseId/sections/:sectionId`, `POST …/lessons`, `PUT …/lessons/order`, `PATCH|DELETE …/lessons/:lessonId` |
| Enrollments | `GET /enrollments/mine` |
| Commerce | `POST /courses/:id/enrollment` (idempotency key), `GET /purchases/mine` |
| Wallet | `GET /wallet`, `GET /wallet/transactions` |
| Media | `POST /media/uploads`, `POST /media/uploads/:id/complete`, `GET /media`, `GET /media/:id`, `DELETE /media/:id` |
| Admin | `/users`, `/groups`, `/admin/courses`, `/admin/catalogs`, `/admin/wallets`, `/admin/purchases`, `/attributes`, `/audit-logs` |
| Ops | `GET /health`, `GET /ready`, `GET /metrics` |

`GET /courses/:id` carries a viewer-relative projection
(`isOwner`, `enrollmentStatus`, `canAccessContent`, `isPurchasable`) that drives the
frontend's CTA, and each lesson carries explicit video state (`hasVideo`, `videoSource`,
`videoAccess`). List endpoints accept `page`/`limit` (max 100) plus whitelisted filters
and sorting.

Admin routes require their concrete attribute, e.g. `users:read`, `wallets:credit`,
`purchases:refund`, `audit:read`.

A ready-made Postman collection and environment live in [`postman/`](postman), including
the exported OpenAPI document.

### First request

```bash
curl -s -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","username":"admin","password":"Str0ngPassw0rd","passwordConfirm":"Str0ngPassw0rd"}'
```

Emails are written to the outbox (`var/email-outbox/outbox.jsonl` plus readable `.txt`
files). Open the verification link, then log in:

```bash
curl -i -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"identifier":"admin@example.com","password":"Str0ngPassw0rd"}'
```

Use `data.accessToken` as `Authorization: Bearer …`; the response also sets the refresh
cookie.

---

## Testing

- **Unit** — `*.spec.ts` next to the source, Vitest, external dependencies mocked.
- **E2E** — `test/*.e2e-spec.ts`, Supertest against the real app created by
  `createE2eApp()` so cookies, validation and the envelope match production. The global
  setup refuses dev/test target collisions, pings Redis and applies pending migrations;
  specs truncate only the tables they touch and clear their own Redis keys.
- E2E files run **sequentially** (`fileParallelism: false`) because they share and
  truncate one database, with 30 s timeouts because password flows run scrypt.
- The media e2e spec additionally needs SeaweedFS and RabbitMQ, since the presigned PUT
  is exercised for real.
- `DATABASE_URL_TEST` / `REDIS_URL_TEST` are disposable; developer data lives in
  `DATABASE_URL` / `REDIS_URL`.

---

## Project structure

```text
src/
  admin/        management use cases, capability guards, policies
  audit/        append-only trail, global interceptor
  cache/        CacheService port + Redis adapter
  commerce/     purchases, acquisition (paid & free), refunds
  common/       envelope, pagination, error codes, exception filter, Swagger
  courses/      courses, catalogs, curriculum and read projections
  database/     TypeORM options, entities wiring, migrations, CLI scripts
  email/        EmailService port + file-outbox adapter
  enrollments/  entitlement reads (My Learning)
  health/       liveness, readiness, metrics
  identity/     auth journeys, tokens, passwords, users, attributes, groups
  media/        asset records, presigned uploads, transcode publisher
  rate-limit/   RateLimiter port + fixed-window Redis adapter
  storage/      StorageService port + SeaweedFS adapter
  transcode/    RabbitMQ consumer + ffmpeg HLS pipeline
  wallets/      balances, ledger, settlement & movement ports
  main.ts       HTTP entry point
  worker.ts     transcode worker entry point
test/           e2e suites and shared infrastructure
postman/        collection, environment, OpenAPI export
```

Module direction stays acyclic: `courses` → `enrollments`, `commerce` → courses +
enrollments + wallets, `admin` → the modules it manages, and nothing imports `commerce`.

---

## Security and production notes

- `.env` is gitignored; never commit URLs, Redis passwords or JWT secrets.
- `CORS_ORIGINS` is an explicit allowlist because credential-bearing requests are
  enabled — `*` is rejected at boot.
- Set `TRUST_PROXY` only behind a known reverse proxy, otherwise clients can spoof the IP
  used by rate limiting.
- Protect `/metrics` with `METRICS_TOKEN` or keep it on a private network.
- The file outbox is a development adapter; bind a real transactional provider to
  `EmailService` before going live.
- Production checklist: `npm run build`, `NODE_ENV=production`, `npm run start:prod` (plus
  the worker if media is enabled), provision Postgres/Redis, run migrations, configure
  backups, terminate TLS in front of the API (the refresh cookie is `Secure` in
  production), and tune `MAX_ACTIVE_SESSIONS`, `AUTH_DENYLIST_MAX_SIZE`,
  `AUTH_CLEANUP_INTERVAL_MS`, `AUDIT_LOG_RETENTION_DAYS`.

## License

Private and unlicensed (`UNLICENSED`). All rights reserved.
