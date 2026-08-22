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

Copy `.env.example` to `.env` when local configuration is needed. Infrastructure
variables are documented now and will be wired in during later phases.

## Docker

Docker Compose currently runs the PostgreSQL service. Use the package scripts
to manage it:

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

## Database migrations

```bash
pnpm migration:run
pnpm migration:revert
```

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
