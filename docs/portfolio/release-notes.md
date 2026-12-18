# Release candidate notes

## Candidate summary

Approo is a TypeScript/Express API for configurable business request approvals, with PostgreSQL/Prisma persistence, a 50-operation OpenAPI contract, role-aware JWT authentication, Zod validation, notifications, audit history, and hardened Docker configuration.

## Verified evidence

- Owner-verified: 177/177 tests passed; zero failed, skipped, or cancelled.
- Owner-verified coverage: 96.15% line, 85.74% branch, 99.40% function.
- Independently verified: typecheck, build, current-source candidate Docker image, exact original database counts, API/database health, isolated candidate DB/API auth, metadata checks, and production dependency audit (zero reported vulnerabilities).
- Local synthetic HTTP check recorded in `performance.md`.

## Release limitations

- Compose ignores file-secret `mode` outside Swarm and exposed a root-owned `0555` read-only mount in the candidate; host ACLs restrict host-side access.
- `/api/v1/health` is liveness only; there is no continuous DB readiness probe.
- Candidate SQL migration files were applied through psql; Prisma CLI migration bookkeeping was not verified in the candidate.
- The original DB count baseline was verified; SHA-256 row fingerprints and a fresh backup/restore rehearsal were not performed.
- The release candidate image was scanned using Docker Scout. The scan reported 2 critical, 9 high, 11 medium and 44 low vulnerabilities. Production deployment remains on hold.
- Live secrets activation and public deployment remain unapproved.

## Proposed commit summary

`docs: prepare Approo backend client demo and release verification`

No commit, push, or publication has been made.
