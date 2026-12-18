# Installation guide

## Prerequisites

- Node.js 24 and npm
- PostgreSQL 18 (or a compatible PostgreSQL service)
- Git for checkout

## Setup

1. Install dependencies with `npm ci`.
2. Create a local database and least-privilege application account.
3. Set `NODE_ENV`, `PORT`, `DATABASE_URL`, and a unique `JWT_SECRET` in the shell or a private local environment file. The signing key must be at least 32 UTF-8 bytes.
4. Configure Prisma CLI migration access separately as described by the project's Prisma configuration; do not point it at production by default.
5. Generate the Prisma client and apply checked-in migrations against the intended development database with `npx prisma generate --config prisma7.config.ts` and `npx prisma migrate deploy --config prisma7.config.ts`.
6. Run `npm run typecheck`, `npm run build`, and `npm run test:unit`.
7. Start with `npm run dev`; check `GET /api/v1/health`.

Example PowerShell session (replace placeholders; do not copy real values into source control):

```powershell
$env:NODE_ENV = 'development'
$env:PORT = '5000'
$env:DATABASE_URL = 'postgresql://approo_local:CHANGE_ME@127.0.0.1:5432/approo_db'
$env:JWT_SECRET = '<generate at least 32 random bytes>'
npm run dev
```

The API server connects to PostgreSQL before it starts listening. If connection setup fails, it exits and emits a safe startup event. See [environment configuration](environment.md) and [troubleshooting](troubleshooting.md).
