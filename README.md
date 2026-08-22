# URL Shortener

## Project setup

```bash
pnpm install
```

## Development

```bash
pnpm docker:up
pnpm migration:run
pnpm dev
```

The application listens on `http://localhost:3000` by default. The health check
is available at `GET /health` and returns `{ "status": "ok" }`.

## Checks

```bash
pnpm lint
pnpm build
```

## Environment

Copy `.env.example` to `.env` when local configuration is needed. PostgreSQL
configuration uses `DATABASE_*` variables, and Redis configuration uses
`REDIS_*` variables.

## Docker

Docker Compose runs the PostgreSQL and Redis services. Use the package scripts
to manage them:

```bash
pnpm docker:up
pnpm docker:ps
pnpm docker:logs
pnpm docker:down
```

The database is exposed on port `5432` by default. If that port is already in
use, set `DATABASE_PORT` to an available host port before starting the service:

```bash
DATABASE_PORT=5433 pnpm docker:up
DATABASE_PORT=5433 pnpm migration:run
```

## Database Migrations

This project uses TypeORM for database migrations.

### Generate a New Migration

Whenever you update your TypeORM entities (e.g., changing column lengths or adding fields), you need to generate a migration file.

Run the following command, replacing `YourMigrationName` with a descriptive name in PascalCase (e.g., `UpdateLinkCodeLength`):

```bash
pnpm migration:generate -- YourMigrationName
```

_Note: The `--` separator is required by `pnpm` to safely append your migration name to the file path configured in `package.json`._

### Run Pending Migrations

To apply all pending migrations to your database schema, run:

```bash
pnpm migration:run
```

### Revert the Last Migration

If you need to undo the most recent migration, run:

```bash
pnpm migration:revert
```

## Redis

Redis is exposed on port `6379` by default. If that port is already in use, set
`REDIS_PORT` to an available host port and use the same value when starting the
application:

```bash
REDIS_PORT=6380 pnpm docker:up
REDIS_PORT=6380 pnpm dev
```

The Redis connectivity check is available at `GET /health/redis`.

## Registration

```text
GET  /register
POST /auth/register
```

Passwords are hashed with Argon2 before being stored. Login, sessions, and link
management are reserved for later phases.

## Authentication

Redis-backed server-side sessions:

```text
GET  /login
POST /auth/login
POST /auth/logout
GET  /auth/me
```

Sessions are stored under `session:<sessionId>` with a configurable TTL. The
browser receives an HttpOnly `sessionId` cookie.

## User link list

```text
GET /links
```

The authenticated `GET /links` page. It shows only the current
user's links with their short URL, destination, creation date, and status.

## Link creation

```text
GET  /links/new
POST /links
```

Only absolute `http://` and `https://` URLs are accepted. Short codes are
cryptographically random 16-character Base62 values. Link listing, editing,
deactivation, and redirects are reserved for later phases.

## Link editing

```text
GET  /links/:code/edit
POST /links/:code/edit
```

The short code remains unchanged; only the destination URL can be updated.

## Link deactivation

```text
POST /links/:code/deactivate
```

Deactivation sets `isActive` to `false` and keeps the database row.

An owner can reactivate a deactivated link:

```text
POST /links/:code/activate
```

This sets `isActive` back to `true`.

## Link deletion

Permanent deletion is a separate owner-only action:

```text
POST /links/:code/delete
```

It removes the link row from PostgreSQL.

## Cache synchronization

Link mutations persist to PostgreSQL first, then synchronize the Redis
`link:<code>` cache. Creation, editing, and activation write the destination;
deactivation and deletion remove the cache entry. Redis failures do not undo or
hide a successful PostgreSQL mutation.

## Short URL redirects

The public `GET /:code` route checks Redis first and returns an HTTP `302`
redirect without rendering a page. On a cache miss, it loads an active,
non-expired link from PostgreSQL and stores its destination in Redis using
`REDIRECT_CACHE_TTL`.

Link creation forms include an idempotency key, so repeated submissions of the
same form reuse the original link instead of creating another database row.
The create button is disabled after the first submit to prevent accidental
double-clicks in the browser.

Missing, inactive, or expired links render a centered `Link not found` page with
the requested current-domain short URL and return HTTP `404`.

## Compile and run the project

```bash
# development
$ pnpm run start

# watch mode
$ pnpm run start:dev

# production mode
$ pnpm run start:prod
```

## Run tests

```bash
# unit tests
$ pnpm run test

# e2e tests
$ pnpm run test:e2e

# test coverage
$ pnpm run test:cov
```
