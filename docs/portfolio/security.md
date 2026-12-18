# Security architecture

## Implemented controls

- Password hashing with bcryptjs at 12 rounds; JWT validation, active-account checks, token-version invalidation, and route-level role authorization.
- Production registration restriction and HTTPS-only production CORS origins.
- Zod input validation, a 100 KiB JSON body limit, and API/login/registration/password-change rate limits.
- Helmet headers, restrictive CSP, frame denial, no-store API responses, and production HSTS.
- Server-generated request IDs and structured HTTP logs that omit request bodies, authorization headers, and query strings.
- Safe error responses; environment secret errors do not echo secret values or paths.
- Bounded file-backed secret reader with UTF-8, regular-file, NUL, and multiline validation.
- Docker candidate containers run as non-root, with read-only root filesystems, dropped capabilities, no-new-privileges, process limits, and an internal DB network.

## Runtime verification and boundaries

The candidate secret directory used a protected Windows ACL limited to SYSTEM, local Administrators, the owner account, and the Docker Desktop account. Candidate DB and API users could read their secret files; the mounts were read-only. Docker Compose warned that `mode: 0400` is ignored for file-backed secrets outside Swarm. The actual Linux mounts were root-owned mode `0555`, and an unrelated UID could read them inside the container. Host ACLs restrict host-side access, but per-container UID isolation is not provided by this Compose file-secret implementation. This is a deployment caveat; these files are not an encrypted vault.

Candidate Docker configuration metadata contained file paths, not raw DB URLs, JWT values, or passwords. The API container ran as UID 1000 and PostgreSQL as UID 999. Both used read-only root filesystems, all capabilities dropped, and no-new-privileges; the API had a 256-process limit. The application necessarily loads secrets into process memory, and Docker operators have privileged runtime access.

The original API and DB containers were started in their existing configuration. DB health and API health passed. `/api/v1/health` is liveness only. API startup waits for DB connectivity, and Compose waits for DB health at startup, but there is no ongoing DB readiness endpoint or API healthcheck. This is sufficient for this local portfolio demo; add readiness monitoring before an orchestrator relies on health probes. The in-memory rate limiter is per process; a scaled deployment needs a shared limiter or edge rate limiting. TLS termination, vault integration, backup/restore, alerting, and production network policy remain deployment responsibilities.

## Release security checklist

Before public release, run an image scan, backup/restore rehearsal, migration review, deployment rehearsal, and external security assessment appropriate to the data and threat model. The production dependency audit reported zero vulnerabilities. No credentials were rotated and no deployment was published.

## December 18, 2026 - Final security assessment

- Combined regression: 177 passed, zero failures or skips.
- Unit tests: 102 passed.
- Production npm dependency audit: zero reported vulnerabilities.
- Actual Linux symbolic-link rejection: PASS.
- Actual Linux permission-denied handling: PASS.
- Synthetic owner-only 0400 secret-file verification: PASS.
- Non-root runtime verification: PASS.

Docker Scout scanned the release candidate image and reported:

- Critical: 2.
- High: 9.
- Medium: 11.
- Low: 44.
- Policy checks: 4 of 7 passed.

These operating-system findings are separate from the npm audit.

The Windows Compose file-backed secret mounts remain mode 0555.
The isolated Linux 0400 test does not resolve this limitation.

Portfolio demonstration is distinct from production deployment.
Production deployment remains on hold pending remediation,
deployment verification and security acceptance.