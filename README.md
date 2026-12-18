# URL Shortener

A small URL-shortening service built as a monolithic NestJS application with
server-side rendered Handlebars pages.

Users can register, authenticate, create short URLs, manage their links, and
redirect visitors to the original destinations.

## Architecture

The application follows a simple monolithic architecture:

- **NestJS** — application server and business logic
- **Handlebars** — server-side rendered UI
- **PostgreSQL** — persistent source of truth
- **Redis** — server-side sessions, redirect cache, and link creation idempotency
- **TypeORM** — PostgreSQL ORM and migrations

There is no separate frontend application. The browser communicates directly
with the NestJS server.

### Architecture diagram

```text
                                ┌─────────────────────┐
                                │       Browser       │
                                └──────────┬──────────┘
                                           │
                                      HTTP / HTTPS
                                           │
                                           ▼
                         ┌──────────────────────────────┐
                         │           NestJS             │
                         │                              │
                         │  ┌────────────────────────┐  │
                         │  │      Controllers       │  │
                         │  │                        │  │
                         │  │ Auth │ Links │ Redirect│  │
                         │  └───────────┬────────────┘  │
                         │              │               │
                         │  ┌───────────▼────────────┐  │
                         │  │       Services         │  │
                         │  │                        │  │
                         │  │ Auth │ Links │ Redirect│  │
                         │  └───────┬────────┬───────┘  │
                         │          │        │          │
                         │  ┌───────▼───┐ ┌──▼───────┐  │
                         │  │ Handlebars│ │   Auth   │  │
                         │  │   Views   │ │  Guard   │  │
                         │  └───────────┘ └────┬─────┘  │
                         └──────────┬──────────┼────────┘
                                    │          │
                       ┌────────────┘          └────────────┐
                       │                                    │
                       ▼                                    ▼
             ┌─────────────────────┐             ┌─────────────────────┐
             │     PostgreSQL      │             │        Redis        │
             │                     │             │                     │
             │  Source of truth    │             │  Server-side        │
             │                     │             │  sessions           │
             │  ┌───────────────┐  │             │                     │
             │  │    users      │  │             │  session:<id>       │
             │  ├───────────────┤  │             │       ↓             │
             │  │    links      │  │             │    userId           │
             │  └───────────────┘  │             │                     │
             │                     │             │  Redirect cache     │
             └─────────────────────┘             │                     │
                                                 │  link:<code>        │
                                                 │       ↓             │
                                                 │   originalUrl       │
                                                 └─────────────────────┘
```

### Data ownership

PostgreSQL is the **source of truth** for users and links.

Redis contains temporary/derived data:

- authenticated user sessions;
- cached link destinations;
- temporary link creation idempotency records.

Redirect cache entries can be rebuilt from PostgreSQL. Sessions and
idempotency records expire in Redis.

### Redirect path

The redirect path is optimized for speed:

```text
GET /<code>
      │
      ▼
    Redis
      │
      ├── HIT ─────► HTTP 302
      │
      └── MISS
           │
           ▼
      PostgreSQL
           │
           ▼
         Redis
           │
           ▼
        HTTP 302
```

The redirect endpoint does not render a Handlebars page.
The redirect endpoint does not display the Handlebars page if a link is found, otherwise the page not-found will be rendered.

## Technology Stack

| Component | Technology |
|-----------|------------|
| Runtime | Node.js |
| Language | TypeScript |
| Package manager | pnpm |
| Backend | NestJS |
| Templates | Handlebars |
| Database | PostgreSQL |
| ORM | TypeORM |
| Cache / sessions | Redis |
| Testing | Jest |
| Containers | Docker Compose |
| Code quality | ESLint + Prettier |

## Features

### Authentication

- User registration
- User login
- User logout
- Server-side sessions
- Session expiration
- Protected routes
- Per-user link ownership

Authentication uses Redis-backed server-side sessions rather than JWT.

### Link management

Authenticated users can:

- create short URLs;
- view their own links;
- edit destination URLs;
- deactivate links;
- reactivate links;
- permanently delete links.

Users cannot access or modify links belonging to other users.

### Short URL generation

Short codes are generated using a cryptographically secure Base62 generator.

The default length is 6 characters. Changing the length affects only new codes.
Existing short URLs continue to resolve, and changing the setting requires no migration.

Example:

```text
https://shortenere.example/3cZ6IcMHIABAIAU1
```

The database enforces uniqueness of short codes. If a collision occurs, a new
code is generated and the operation is retried.

### URL validation

Only absolute `http://` and `https://` URLs are accepted.

Unsafe schemes such as the following are rejected:

```text
javascript:
data:
file:
```

## Prerequisites

Make sure the following are installed:

- Node.js
- pnpm
- Docker
- Docker Compose

## Project Setup

Install dependencies:

```bash
pnpm install
```

Copy the example environment file:

```bash
cp .env.example .env
```

Adjust the environment variables if necessary.

## Environment

The application is configured through environment variables.

The main configuration groups are:

```text
DATABASE_*
REDIS_*
SESSION_TTL
REDIRECT_CACHE_TTL
SHORT_URL_BASE
```

For local development, copy `.env.example` to `.env`. It includes these settings
for a small demo.

| Setting | Demo value | Accepted values | When unset |
|---------|------------|-----------------|------------|
| `SHORT_CODE_LENGTH` | `6` | Integer from 4 to 16 | 16 |
| `MAX_REGISTERED_USERS` | `100` | Positive safe integer | Unlimited registrations |
| `MAX_LINKS_PER_USER` | `20` | Positive safe integer | Unlimited links per user |

Invalid values prevent startup and the error names the setting. To use a default,
omit the variable. Use the same settings on all application instances sharing a
database.

PostgreSQL counts all registered accounts toward the registration limit and all
stored links owned by a user toward that user's limit, including deactivated
links. Deleting a link frees a slot. Editing or reactivating a link uses its
existing slot. If a limit is lowered, existing accounts, links, and redirects
are preserved. New registrations or links are blocked while usage is at or
above the corresponding limit.

## Local Development

### 1. Start infrastructure

Start PostgreSQL and Redis:

```bash
pnpm docker:up
```

Check running containers:

```bash
pnpm docker:ps
```

### 2. Run database migrations

```bash
pnpm migration:run
```

### 3. Start the application

```bash
pnpm start:dev
```

The application listens on:

```text
http://localhost:3000
```

by default.

Application health checks are available during local development. Set
`NODE_ENV=production` when running the production server. Both application
health routes return `404` in that environment.

Health check:

```text
GET /health
```

Expected response:

```json
{
  "status": "ok"
}
```

Redis health check:

```text
GET /health/redis
```

## Docker

Docker Compose provides the local infrastructure required by the application:

```text
PostgreSQL
Redis
```

Compose publishes PostgreSQL and Redis on `127.0.0.1` for local development.
The production stack uses its own Compose file, networks, and volumes.

Available commands:

```bash
pnpm docker:up
pnpm docker:ps
pnpm docker:logs
pnpm docker:down
```

### PostgreSQL port

PostgreSQL uses port `5432` by default.

Run migrations using the same port:

```bash
DATABASE_PORT=5432 pnpm migration:run
```

### Redis port

Redis uses port `6379` by default.

```bash
REDIS_PORT=6379 pnpm docker:up
```

Start the application using the same Redis port:

```bash
REDIS_PORT=6379 pnpm start:dev
```

## Production deployment

### Check build and host requirements

Build from the repository root with a running Docker Engine that supports Linux
containers, Docker Buildx, and Docker Compose v2.24.4 or newer. The Dockerfile
installs Node.js and pnpm dependencies inside the build environment.

```bash
docker version
docker compose version
docker buildx version
docker buildx inspect
docker info --format '{{.OSType}}/{{.Architecture}} | CPUs: {{.NCPU}} | RAM bytes: {{.MemTotal}} | Docker data: {{.DockerRootDir}}'
docker system df
```

Check that `docker version` shows a server and that the builder lists the target
platform. Use `linux/amd64` for x86-64 or `linux/arm64` for 64-bit ARM. Check
free disk space on the filesystem backing Docker's data directory on the daemon
host. `docker system df` shows Docker's current usage. Budget additional space
for build cache and persistent volumes. The builder needs network access to the
container registries and npm registry to fetch base images and dependencies.

### Build and start the stack

For public HTTPS, point the domain at the deployment host's public address and
allow inbound TCP 80 and 443 through any host or upstream firewall. Make sure
those host ports are available for Caddy. Set `APP_DOMAIN` to the hostname
without a scheme, port, or path.

```bash
umask 077
cp .env.production.example .env.production
# Edit .env.production and set the public hostname and a strong database password.
docker compose --env-file .env.production -f docker-compose.prod.yml config --quiet
docker compose --env-file .env.production -f docker-compose.prod.yml build app
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --wait
```

To build and start in one command, use `up -d --build --wait` with the same
Compose options. For a local HTTPS check, use the smoke test below.

Caddy handles HTTP-to-HTTPS redirects and provisions the certificate once DNS
and ingress are working. PostgreSQL, Redis, and NestJS have no published ports.
Both `/health` and `/health/redis` return 404 in production. Docker checks the
application's TCP listener internally. After startup, replace the example
hostname with your domain and verify HTTPS and the public health route.

```bash
curl -I https://short.example.com/
curl -sS -o /dev/null -w '%{http_code}\n' https://short.example.com/health
```

The second command should print `404`.

### Updates and backups

Run the same build and start commands for updates. The single application
container runs pending migrations before launching NestJS on every start.
On failure, the app stays unavailable and Compose logs the migration error.
Check status and logs with the same Compose options:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail=100 app caddy
```

Back up PostgreSQL before updates. For example, save a logical dump to a private
file and copy it off the host.

```bash
umask 077
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > postgres.dump
```

Restore with `pg_restore` into a fresh database and validate the restored stack
before switching traffic. Keep separate backups of Redis and Caddy volumes if
you need Redis-backed state and the existing TLS material after a host failure.
Regular `docker compose down` with the production options retains named volumes.
Using `down -v` deletes the database, Redis, and Caddy volumes. The production
project starts with its own data, independent of the development project.

### Build on another machine

If the deployment host has limited build resources, build and export the
application image on another machine. Set `--platform` to match the deployment
host. This example builds for ARM64.

```bash
docker buildx build --platform linux/arm64 --load -t url-shortener-prod-app .
docker save url-shortener-prod-app | gzip > url-shortener-app.tar.gz
```

Transfer the archive to the deployment host and run these commands from the
repository.

```bash
docker load -i url-shortener-app.tar.gz
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --no-build --wait
```

### Measure image size and resource use

Use the production Compose options to list the images and measure running
container usage.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml images
docker compose --env-file .env.production -f docker-compose.prod.yml stats --no-stream
```

Docker reported these AMD64 image sizes during the local smoke test: app 70 MB,
Caddy 23 MB, PostgreSQL 110 MB, and Redis 17 MB (about 220 MB summed). These
figures exclude build cache and persistent volumes. The local stack used about
132 MiB of container memory just after startup. Measure usage under expected
load on the deployment host.

### Local production smoke test

This runs the production image with disposable data and publishes Caddy only
at `https://localhost:8443`. Use a separate shell or unset production variables
before running the example.

```bash
export APP_DOMAIN=localhost DATABASE_PASSWORD=local-smoke
docker compose -f docker-compose.prod.yml -f docker-compose.smoke.yml up -d --build --wait
docker compose -f docker-compose.prod.yml -f docker-compose.smoke.yml \
  cp caddy:/data/caddy/pki/authorities/local/root.crt ./smoke-root.crt
curl --cacert smoke-root.crt -I https://localhost:8443/
curl --cacert smoke-root.crt -s -o /dev/null -w '%{http_code}\n' https://localhost:8443/health
curl --cacert smoke-root.crt -s -o /dev/null -w '%{http_code}\n' https://localhost:8443/health/redis
```

Both health requests should print `404`. Caddy issues a test certificate from
its own local CA. Use the exported public CA certificate with test clients.
For a browser smoke test, use a test profile or trust store. Register and log in,
create a short link, and check that it uses `https://localhost:8443` and redirects
to the original URL. Recreate the containers with `up -d --force-recreate --wait`
using the same two Compose files and verify that the link still resolves.
Remove the containers with `down` using those files. Add `-v` only when you want
to discard the local smoke data and CA.

## Database Migrations

The project uses TypeORM migrations to manage the PostgreSQL schema.

### Run pending migrations

```bash
pnpm migration:run
```

### Generate a migration

After changing TypeORM entities, generate a migration:

```bash
pnpm migration:generate -- YourMigrationName
```

For example:

```bash
pnpm migration:generate -- UpdateLinkCodeLength
```

The `--` separator is required by pnpm to safely pass the migration name to
the configured TypeORM command.

### Revert the last migration

```bash
pnpm migration:revert
```

Database schema changes should be committed together with their migrations.

## Application Routes

### Non-production health routes

```text
GET /health
GET /health/redis
```

### Public routes

```text
GET /register
POST /auth/register

GET /login
POST /auth/login

GET /dashboard
GET /api/stats

GET /:code
```

### Authenticated routes

```text
POST /auth/logout
GET  /auth/me

GET  /links
GET  /links/new
POST /links

GET  /links/:code/edit
POST /links/:code/edit

POST /links/:code/activate
POST /links/:code/deactivate
POST /links/:code/delete
```

## Authentication

Authentication uses **server-side Redis sessions**.

Login and registration share Redis-backed limits across application instances.
Each fixed 10-minute window allows 30 login submissions per IP, 5 registrations
per IP, and 10 failed login attempts per normalized email address. In-flight
logins reserve an account attempt and release it on success. Requests over the
limit return `429` with a `Retry-After` header.

If the app runs behind a reverse proxy, set `TRUSTED_PROXY_ADDRESSES` to the
comma-separated IP addresses or CIDR ranges of the trusted proxies. Restrict
direct access to the app and have the edge proxy sanitize forwarded headers.
With the variable unset, the app uses the direct peer address.

After successful login, the server creates an opaque session ID:

```text
session:<sessionId> → userId
```

The browser receives the session ID in an HttpOnly cookie.

The session has a configurable TTL.

Authentication endpoints:

```text
GET  /login
POST /auth/login
POST /auth/logout
GET  /auth/me
```

Passwords are hashed with Argon2 before being stored in PostgreSQL.

Plaintext passwords are never stored.

### Authorization

Link management is restricted to the authenticated owner.

For example:

```text
User A
  │
  ├── Link 1
  └── Link 2

User B
  │
  └── Link 3
```

User A can manage Link 1 and Link 2, but cannot access or modify Link 3.

Authorization is enforced on the server and does not depend on frontend behavior.

## Link Management

### List links

```text
GET /links
```

Displays the authenticated user's links, including:

- destination URL;
- short URL;
- creation date;   // not implemented
- successful redirects counted for each link;
- status;
- actions.

Only links belonging to the current user are returned.

### Create a link

```text
GET  /links/new
POST /links
```

The destination must be an absolute `http://` or `https://` URL.

The create form uses an idempotency key so that repeated submissions of the
same form do not create duplicate links.

The create button is disabled after the first submission to prevent accidental
double-clicks in the browser.

### Edit a link

```text
GET  /links/:code/edit
POST /links/:code/edit
```

Only the destination URL can be changed.

The short code remains unchanged.

### Deactivate a link

```text
POST /links/:code/deactivate
```

Deactivation sets:

```text
isActive = false
```

The database row is preserved.

A deactivated link cannot be used for redirects.

### Reactivate a link

```text
POST /links/:code/activate
```

Reactivation sets:

```text
isActive = true
```

### Delete a link

```text
POST /links/:code/delete
```

Deletion permanently removes the link from PostgreSQL.

## Redirects and Cache

Public short URLs use:

```text
GET /:code
```

A successful redirect returns:

```text
HTTP 302 Found
Location: <original URL>
```

No intermediate page is rendered.

### Cache lookup

Redis is checked first:

```text
link:<code> → originalUrl
```

On a cache hit:

```text
Redis
  ↓
HTTP 302
```

On a cache miss:

```text
Redis
  ↓
PostgreSQL
  ↓
Redis SET
  ↓
HTTP 302
```

Only active and non-expired links can be redirected.

Missing, inactive, or expired links return HTTP `404` and render a centered
`Link not found` page.

The page displays the requested short URL using the current domain.

### Click counts

After a successful GET redirect response finishes, the app queues a click in a
Redis Stream. A background worker processes the stream in batches and stores
the totals in PostgreSQL. Refresh **My Links** to see the latest totals.
Existing links start at zero when the migration is applied.

The worker updates the totals and stream checkpoint together, so a retried
batch is counted once. A click can be missed if the app stops before enqueueing
it or Redis is unavailable at that point.

### Cache synchronization

PostgreSQL is updated first and remains the source of truth.

After a successful mutation, Redis is synchronized:

| Operation | PostgreSQL | Redis |
|-----------|------------|-------|
| Create | Insert | Set |
| Edit | Update | Update |
| Activate | Update | Set |
| Deactivate | Update | Delete |
| Delete | Delete | Delete |

Redis failures do not roll back or hide a successful PostgreSQL mutation.

The redirect cache uses the configurable `REDIRECT_CACHE_TTL`.

## Public Statistics Dashboard

Run the app using the [local development steps](#local-development) and open
`http://localhost:3000/dashboard` (or use your configured port). The Dashboard
link is available in the header. The page and its JSON endpoint,
`GET /api/stats`, are public. The page polls every 30 seconds while visible.

- Stored links and registered accounts are current PostgreSQL counts. The link
  count includes inactive and expired rows.
- Successful redirects since collection began come from a Redis lifetime
  counter. There is no historical backfill and requests can include bots or
  repeat visitors.
- Successful redirects show today, the last seven and 30 UTC calendar days,
  and all time. Current windows include today so far. Redirect outcomes
  show the last seven days. Outcomes distinguish success, missing/inactive/expired
  links, and internal errors. Only GET requests with a supported short-code
  shape count.
- Redis cache hit rate is hits divided by hits plus misses. Redis errors are
  excluded from that denominator. PostgreSQL can resolve a Redis cache miss.
- Uptime is the current NestJS process lifetime. Cached health checks report
  what the running application can reach. The dashboard itself is unavailable
  when the server is offline.

Redirect collection uses in-memory counters with a ten-second batch flush.
The API serves a snapshot refreshed about every 30 seconds. The UI shows
timestamps and distinguishes unavailable data from zero activity.
See [Public dashboard data flow](ARCHITECTURE.md#public-dashboard-data-flow) for
Redis keys, retention, durability and failure behavior.

### Redirect benchmark

Measured against isolated local PostgreSQL and Redis containers using warmed
NestJS processes, 20 concurrent requests, and identical seeded links. Each
build ran five rounds of 8,000 Redis cache hits and 2,000 cache misses.
These are client-observed HTTP timings. The table shows medians across the
five rounds, with total error counts.

| Build | Cache result | Requests/s | Mean (ms) | P50 (ms) | P95 (ms) | P99 (ms) | Errors |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | Hit | 6,164 | 3.23 | 3.04 | 4.47 | 8.60 | 0 |
| Dashboard | Hit | 6,080 | 3.27 | 3.14 | 4.28 | 6.87 | 0 |
| Baseline | Miss | 2,192 | 9.07 | 8.85 | 11.89 | 15.19 | 0 |
| Dashboard | Miss | 2,160 | 9.22 | 9.09 | 11.64 | 14.55 | 0 |

An initial comparison showed a larger throughput drop. In the back-to-back
rerun above, median throughput was 1.4% lower for hits and 1.5% lower for
misses. Local throughput varied considerably across runs.

## Testing

Run unit tests:

```bash
pnpm test
```

Run end-to-end tests:

```bash
pnpm test:e2e
```

Run tests with coverage:

```bash
pnpm test:cov
```

The e2e test suite should use a dedicated test database and Redis instance
rather than the normal development database.

## Checks

Run linting:

```bash
pnpm lint
```

Build the application:

```bash
pnpm build
```

A typical verification sequence is:

```bash
pnpm lint
pnpm test
pnpm test:e2e
pnpm build
```

## Running the Application

### Development

```bash
pnpm start:dev
```

### Standard start

```bash
pnpm start
```

### Production

```bash
pnpm start:prod
```

## Development Workflow

For local development:

```text
1. Start PostgreSQL and Redis
        ↓
2. Run database migrations
        ↓
3. Start NestJS
        ↓
4. Open the application in the browser
```

Commands:

```bash
pnpm docker:up
pnpm migration:run
pnpm start:dev
```

Before committing changes:

```bash
pnpm lint
pnpm test
pnpm build
```
