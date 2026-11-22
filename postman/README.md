# MiCurso Postman collection

Files in this folder:

| File | Purpose |
| --- | --- |
| `mi-curso.postman_collection.json` | Full request collection, generated from the OpenAPI document and grouped by tag |
| `mi-curso-local.postman_environment.json` | Local environment: `baseUrl`, `accessToken`, `refreshToken` variables |
| `openapi.json` | OpenAPI 3 document exported from the running app (`GET /docs-json`) |

## Setup

1. Start the backend: `npm run start:dev` (default `http://localhost:3000`).
2. Import **both** JSON files into Postman (Import → file), then select the
   **MiCurso Local** environment in the top-right picker.
3. Bootstrap an admin account once (see below), log in and store the token:
   - Send `POST {{baseUrl}}/auth/login` with
     `{ "identifier": "<email or username>", "password": "<password>" }`.
   - Copy `data.accessToken` from the response into the **accessToken**
     environment variable. The collection's bearer auth references
     `{{accessToken}}`, so every guarded request works from then on.
   - Access tokens expire after 15 minutes; repeat the step (or call
     `POST /auth/refresh` with the refresh cookie) when you see 401
     `invalid_token`.

> Admin bootstrap on a fresh database:
> `npm run db:migration:run` then `npm run create-superuser` (interactive:
> username, email, password, confirmation). Superusers hold every capability.

## Conventions the collection follows

- Success responses are `{ "success": true, "data": … }`; paged lists read
  `data.page` + `data.pagination`; errors read `error.code` / `error.meta`.
- `POST /admin/wallets/:userId/credits` (and future commerce POSTs) require an
  `Idempotency-Key` header — set any unique string; replaying the same key and
  body returns the original result with `replayed: true`.
- `POST /auth/refresh` reads the httpOnly refresh **cookie**, which Postman
  stores automatically after a login against the same host.
- The `user-agent` header on auth routes is optional; Postman sends its own.

## Regenerating

The document comes from the live app, so any controller/DTO change invalidates
these files. To refresh: boot the app, save `GET /docs-json` over
`postman/openapi.json`, then re-import (or reconvert with
`npx openapi-to-postmanv2`).
