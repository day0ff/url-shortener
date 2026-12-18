# URL Shortener — Architecture Decision

## Context

The goal is to build a URL-shortening service where users can:

* register and log in;
* create short URLs;
* view their own links;
* edit, activate/deactivate, and delete links;
* redirect visitors to the original destination.

The main non-functional requirement is **fast redirects**. The application also has a relatively small UI and limited business logic.

I chose a **modular monolithic NestJS application with server-side rendered Handlebars, PostgreSQL, and Redis**.

## Selected Architecture

```text
                         ┌──────────────┐
                         │   Browser    │
                         └──────┬───────┘
                                │
                           HTTP / HTTPS
                                │
                                ▼
                    ┌────────────────────────┐
                    │        NestJS          │
                    │                        │
                    │  Controllers           │
                    │  Services              │
                    │  Authentication        │
                    │  Authorization          │
                    │  Handlebars            │
                    └───────┬─────────┬──────┘
                            │         │
                            ▼         ▼
                     PostgreSQL     Redis
                     ──────────     ─────
                     users          sessions
                     links          URL cache
```

I chose a monolithic approach to minimize deployment and operational complexity while meeting the expected load and functional requirements.

The application is divided into logical modules inside one NestJS process. Authentication, link management, and redirects have separate controllers and services, but they share the same application and deployment.

### PostgreSQL

PostgreSQL stores the persistent application data and acts as the source of truth.

The main entities are:

```text
User
  │
  └── Link
```

A link contains information such as:

* owner;
* short code;
* destination URL;
* active/inactive status;
* creation and update timestamps;
* expiration information, if applicable.

PostgreSQL provides:

* transactions;
* foreign keys;
* unique constraints;
* reliable persistence;
* straightforward ownership queries.

### Redis

Redis stores sessions, redirect cache entries, click events, and dashboard counters.

**Session storage**

After login, the server creates an opaque session ID:

```text
session:<sessionId> → userId
```

The browser stores the session ID in an HttpOnly cookie.

This keeps authentication state on the server and makes session invalidation straightforward.

**Redirect cache**

Redis stores:

```text
link:<shortCode> → originalUrl
```

This removes the PostgreSQL query from the normal redirect path.

### Handlebars

The application has only a few user-facing pages:

* registration;
* login;
* user's links;
* create link;
* edit link;
* public statistics dashboard;
* error pages.

For this type of UI, server-side rendering is sufficient. A separate React application would add another build and deployment pipeline without providing much benefit.

The redirect endpoint does not render a page. It returns an HTTP redirect directly.

## Redirect Flow

The redirect path is the most performance-sensitive part of the application.

### Cache hit

```text
GET /abc123
      │
      ▼
    Redis
      │
      ▼
  HTTP 302
```

The common case requires a single Redis lookup.

### Cache miss

```text
GET /abc123
      │
      ▼
    Redis
      │
      │ miss
      ▼
 PostgreSQL
      │
      ▼
    Redis
      │
      ▼
  HTTP 302
```

PostgreSQL is queried only when the URL is not already cached.

The cache contains derived data, so PostgreSQL remains authoritative.

## Public Dashboard Data Flow

```text
GET /:code ──→ existing Redis/PostgreSQL resolution ──→ redirect response
                  │
                  └─→ bounded in-memory counters ──→ Redis batch every 10 seconds

GET /dashboard ──→ Handlebars page ──→ GET /api/stats ──→ cached snapshot
                                                             ▲
                                  Redis aggregates + PING ──┤
                              PostgreSQL counts and health ──┘
                                           shared refresh every 30 seconds
```

`StatisticsModule` owns the collector, Redis storage, snapshot and two public
routes. It registers before the single-segment redirect route. The generator
reserves `dashboard` case-insensitively. If a custom-length deployment already
has a link with that code, that path is served by the dashboard and the link
needs a replacement code before rollout. The dashboard page uses the shared
session header and falls back to the guest header if a session lookup fails.
The statistics API skips session lookups and returns only aggregate values and
service states.

The dashboard's **+ New Link** action reuses the authenticated
`GET /links/new` form. Guests are sent to `/login`. The personalized
Handlebars response uses `Cache-Control: private, no-store`.

The overview shows current PostgreSQL counts for stored links and registered
accounts, plus the lifetime successful redirect total. The Successful
redirects panel shows today, the last seven and 30 UTC calendar days, and all
time. Both recent windows include today so far. The Redirect outcomes panel
shows successful, missing/inactive/expired, and internal-error counts for the
last seven UTC calendar days. Its Redis cache hit rate is hits divided by hits
plus misses over the same period. Redis errors are excluded from that rate.
App uptime measures the current NestJS process lifetime.

The redirect handler reuses the result of its existing Redis GET to record a
cache hit or miss. It records the outcome of each eligible GET and attributes
it to the UTC day when the request entered the handler. Collection adds no
awaited work or database queries to redirects and is independent of the existing
per-link click stream.

| Redis key | Data | Retention |
| --- | --- | --- |
| `stats:redirects:lifetime` | Outcome totals and collection start timestamps | No TTL |
| `stats:redirects:day:YYYY-MM-DD` | Redirect outcomes and completed cache lookups | Expires at UTC midnight 30 days after the bucket date |
| `stats-rate:<digest>:<minute>` | API request count for the current minute | Until the next minute |

Existing installations keep their lifetime successful count. On upgrade, retained
daily buckets seed lifetime missing and error totals and receive the longer
retention. The dashboard shows when daily coverage begins because expired
buckets cannot be reconstructed.

The collector swaps its pending counters into a single bounded batch. Redis
applies the lifetime and daily increments together in a Lua script. Failed or
unconfirmed batches are discarded without replay, so an ambiguous response
does not cause a second increment. Counts can understate actual traffic
during outages or abrupt shutdowns. Graceful shutdown attempts to flush
pending counters. The existing Compose Redis volume retains persisted data;
the project does not configure AOF or a dashboard backup. A normal restart
of the isolated Redis container preserved both the lifetime and daily counts. Lifetime counters
survive restarts when the underlying Redis data is retained. An abrupt Redis
failure can lose writes since its last persistence point.

The snapshot refresh runs once per application process, with no overlapping
refreshes. A separate bounded-time Redis connection handles aggregation and
reuses Redis PING for health. A single PostgreSQL query returns both current
counts and doubles as the PostgreSQL check. The dashboard marks the result
unavailable after two seconds and avoids starting another query while the
original is pending. The health endpoints keep their existing contracts.
When refreshes fail, the API keeps previously collected values and timestamps.
The browser fetches the snapshot on page load, every 30 seconds while the
page is visible, and when the page becomes visible again. If a browser
request fails, the page keeps the last snapshot it received and retries
automatically.
The API rate limit is 60 requests per minute per client IP using hashed
identities. It fails open if the limiter is unavailable so visitors can still
see cached stats and health.

## Why PostgreSQL + Redis?

The system has two different data access patterns.

User and link management requires relational data:

```text
User
  └── owns many Links
```

The redirect operation requires a simple key-value lookup:

```text
shortCode → originalUrl
```

This approach cleanly separates responsibilities:

```text
PostgreSQL → relational integrity and persistent data
Redis      → high-speed lookups and sessions
```

PostgreSQL handles the data model and consistency requirements, while Redis handles the high-frequency redirect path.

This also avoids using the cache as the primary storage for links. If Redis is unavailable or its data is lost, the application can rebuild the cache from PostgreSQL.

# Alternative: 1. PostgreSQL Only

The simplest architecture would be:

```text
Browser
   │
   ▼
NestJS
   │
   ▼
PostgreSQL
```

Every redirect would query PostgreSQL:

```text
GET /abc123
      ↓
PostgreSQL
      ↓
HTTP 302
```

### Advantages

* Very simple infrastructure.
* Only one database.
* No cache invalidation.
* Strong consistency.
* Easy local development.
* Easy backup and recovery.

### Disadvantages

* Every redirect requires a database query.
* The database handles both transactional operations and the highest-frequency read path.
* More database resources are consumed by redirects.

This would be sufficient for a small prototype, but Redis provides a better fit for the redirect workload with relatively little additional complexity.

# Alternative: 2. NoSQL / Key-Value Database

A NoSQL database could model the primary lookup as:

```text
abc123 → https://example.com/...
```

This matches the redirect operation very well.

### Advantages

* Very fast key-based lookups.
* Natural representation of short code → URL.
* Good horizontal scalability.
* Simple access pattern for redirects.

### Disadvantages

The application also needs user and link management:

```text
User
  └── Links
```

This introduces requirements such as:

* user/link ownership;
* unique email addresses;
* unique short codes;
* updates;
* deactivation;
* deletion;
* transactions;
* relationships between users and links.

PostgreSQL provides these features naturally.

A NoSQL solution would still be technically possible, but it would solve the redirect problem better than the user-management and link-management problems.

For the current requirements, PostgreSQL + Redis gives a more balanced design.

# Alternative: 3. React SPA + NestJS API

Another option would be:

```text
Browser
   │
   ▼
React
   │
   ▼
NestJS API
   │
   ├── PostgreSQL
   └── Redis
```

### Advantages

* Rich client-side interactions.
* Clear frontend/backend separation.
* React ecosystem and reusable UI components.
* Easier to evolve into a larger client application.

### Disadvantages

* Separate frontend application.
* Additional build and deployment process.
* More client-side authentication state.
* More API code.
* More dependencies.
* More implementation effort.

The current application has only a handful of pages and forms. Handlebars provides everything required without introducing a separate frontend application.

React would become more attractive if the UI evolved into a complex client-side application.

# Alternative: 4. Microservices

The system could also be split into separate services:

```text
                         API Gateway
                              │
              ┌───────────────┼───────────────┐
              ▼               ▼               ▼
        Auth Service     Link Service    Redirect Service
              │               │               │
              ▼               ▼               ▼
          Database         Database          Redis
```

### Advantages

* Services can be deployed independently.
* Individual components can scale independently.
* Clear service boundaries.
* Teams can work on services independently.

### Disadvantages

* More infrastructure.
* Network communication between services.
* Distributed failure handling.
* More complicated local development.
* More complicated testing.
* More monitoring and deployment requirements.
* Higher operational overhead.

For this application, the additional complexity does not provide enough benefit.

A modular monolith gives us clear boundaries inside the codebase while keeping deployment and debugging simple.

# Architecture Comparison

| Architecture                        | Complexity  | Redirect Performance | Data Management | Scalability   | Fit       |
| ----------------------------------- | ----------- | -------------------- | --------------- | ------------- | --------- |
| PostgreSQL only                     | Low         | Good                 | Excellent       | Good          | ★★★       |
| NoSQL only                          | Low–Medium  | Excellent            | Good            | Excellent     | ★★★       |
| **NestJS + PostgreSQL + Redis**     | **Medium**  | **Excellent**        | **Excellent**   | **Very good** | **★★★★★** |
| React + NestJS + PostgreSQL + Redis | Medium–High | Excellent            | Excellent       | Very good     | ★★★★      |
| Microservices                       | High        | Excellent            | Complex         | Excellent     | ★★        |

The selected architecture gives a good balance between performance, consistency, maintainability, and implementation complexity.

# Main Trade-off

The main additional complexity comes from Redis.

Without Redis:

```text
Redirect → PostgreSQL
```

With Redis:

```text
Redirect → Redis
```

Redis introduces cache invalidation and another infrastructure dependency.

The cache is simple, however, because the cached value is just:

```text
shortCode → originalUrl
```

PostgreSQL remains the source of truth.

When a link changes:

```text
1. Update PostgreSQL
2. Update or invalidate Redis
```

If Redis becomes unavailable, the persistent link data remains intact.

This makes Redis a performance optimization rather than a dependency for data integrity.

# Conclusion

I chose a **modular monolith with NestJS, PostgreSQL, Redis, and Handlebars** because it matches the current requirements without adding unnecessary infrastructure.

The responsibilities are clearly separated:

```text
NestJS      → application logic
Handlebars  → server-rendered UI
PostgreSQL  → persistent relational data
Redis       → sessions and redirect cache
```

The architecture optimizes the most important operation — short URL resolution — while keeping user and link management straightforward.

It also leaves room for future growth. If traffic increases significantly, Redis and the NestJS application can be scaled horizontally. If a particular domain eventually requires independent scaling or deployment, it can be extracted from the monolith later without requiring the system to start as microservices.


# Production Docker Deployment

```mermaid
flowchart LR
    Client -->|TCP 80 and 443| Caddy
    Caddy -->|Proxy network| App[NestJS]
    App -->|Internal data network| Redis
    App -->|Internal data network| PostgreSQL
```

Caddy is the only service with host ports. Its public-facing network allows
certificate acquisition and renewal. The application trusts Caddy's assigned
proxy address when resolving the client IP and HTTPS scheme. Only the app
joins both the proxy and data networks. The Caddy admin API is disabled.
Service logs are rotated by Docker, and Caddy does not enable per-request
access logging.

The multi-stage application build uses the pnpm lockfile and packages
production dependencies, compiled JavaScript and migrations, Handlebars
templates, and static assets. A minimal runtime image contains the Node binary
and shared libraries. Node runs as a non-root user. Compose injects the database
credential at runtime. The build context uses an allowlist and leaves
out local deployment files and credentials.

Startup waits for PostgreSQL and Redis to report healthy. The single application
instance runs the compiled TypeORM migrations before opening its TCP listener.
Redeployments replace that instance and may briefly interrupt traffic. The
internal TCP check confirms that NestJS is listening. The public health routes
continue returning 404 in production. On shutdown, NestJS uses its lifecycle
hooks to close connections and attempt to flush pending statistics and clicks.

PostgreSQL and Redis each use a named volume. PostgreSQL is authoritative for
links. Redis uses append-only persistence with its default once-per-second
fsync policy, so an abrupt interruption can lose recent writes. Pending work
buffered in the application can also be lost. Redis retains its non-evicting
behavior because sessions and counters share the instance with the URL cache.
On a small VM, monitor Redis memory and volume growth. Caddy stores certificates
and configuration in separate volumes. Named volumes survive container recreation,
while recovery after VM loss depends on off-host backups.

The local smoke override runs the same app image with a separate Compose
project, a dedicated proxy subnet, and loopback-only Caddy HTTPS backed by its
local certificate authority.
