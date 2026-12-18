# Approo Backend API

Approo is a REST API for configurable, multi-step business request approvals. It gives employees a place to submit and track requests, managers and administrators a controlled approval workflow, and administrators tools for managing users, departments, request types, workflows, notifications, analytics, and audit history.

## Project snapshot

- Node.js 24, TypeScript, Express 5, PostgreSQL 18, Prisma 7, Zod, JWT
- OpenAPI 3.1 description with **50 operations** in `docs/openapi.json`
- Five Prisma migrations and nine application data models
- Local Docker Compose and file-backed secret candidate configurations
- Latest manually verified suite: **177/177 passed**, zero failed/skipped/cancelled; **96.15% line, 85.74% branch, 99.40% function coverage**.
- This session verified original database counts, existing API health, and an isolated file-secret Docker rehearsal. See the [release verification report](docs/portfolio/automated-testing.md).

## Run locally

Requirements: Node.js 24, npm, and PostgreSQL 18 (or a compatible PostgreSQL server).

```powershell
npm ci
$env:NODE_ENV = 'development'
$env:PORT = '5000'
$env:DATABASE_URL = 'postgresql://approo_local:CHANGE_ME@127.0.0.1:5432/approo_db'
$env:JWT_SECRET = '<at least 32 random UTF-8 bytes>'
npm run typecheck
npm run build
npm run dev
```

Set a strong, unique development JWT key; the shown database URL is a placeholder. Create the database and apply migrations using the configured Prisma CLI workflow before using database-backed endpoints. Never commit actual credentials. See [installation](docs/portfolio/installation.md), [environment configuration](docs/portfolio/environment.md), and [database architecture](docs/portfolio/database.md).

The API listens at `http://localhost:5000`; liveness is `GET /api/v1/health`. It is not a database readiness probe. Interactive Swagger UI is enabled only in development at `/docs`. The versioned OpenAPI contract is [docs/openapi.json](docs/openapi.json).

## Business modules

Authentication and user management; departments and request types; configurable workflows; request submission and cancellation; approval decisions; notifications; audit history; and analytics. The API uses employee, manager, and administrator roles.

## Architecture and security

Express routes call controllers, Zod validators, and services; Prisma accesses PostgreSQL. Security controls include password hashing, signed JWTs with token-version checks, role authorization, rate limits, exact-origin CORS, Helmet headers, request correlation IDs, safe structured logs, and file-backed secret support. See the [architecture](docs/portfolio/architecture.md) and [security](docs/portfolio/security.md) guides.

## Test and demo

```powershell
npm run typecheck
npm run build
npm run test:unit
npm run test:coverage
node --import tsx scripts/benchmark-local.mjs
```

The integration runner is safety-locked to the dedicated `approo_test_db` database and cleans its synthetic records after a successful run. The local benchmark uses synthetic configuration, sends requests only to an ephemeral loopback listener, and does not connect to PostgreSQL. Review its scope before comparing results. A client demonstration sequence is in [client-demo.md](docs/portfolio/client-demo.md).

## Delivery notes

See [installation](docs/portfolio/installation.md), [Docker deployment](docs/portfolio/docker-deployment.md), and [troubleshooting](docs/portfolio/troubleshooting.md). The [client delivery package](client-delivery/README.md) points to the sanitized overview, OpenAPI contract, configuration templates, and release notes. The v1.0.0 portfolio source has been published to GitHub. Production deployment remains on hold pending container security remediation.
