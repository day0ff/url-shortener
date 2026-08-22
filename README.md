# URL Shortener

## Project setup

```bash
pnpm install
```

## Development

```bash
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
