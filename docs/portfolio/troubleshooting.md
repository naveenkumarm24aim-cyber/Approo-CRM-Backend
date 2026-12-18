# Troubleshooting

| Symptom | Checks |
|---|---|
| Startup exits safely | Verify `NODE_ENV`, `PORT`, one database secret source, one JWT source, PostgreSQL reachability, and migration state. Do not paste credentials into logs/issues. |
| Invalid environment configuration | Check PostgreSQL URL syntax, JWT secret length (32 UTF-8 bytes minimum), UTF-8 file encoding, 16 KiB maximum, no NUL/multiple lines, and direct/file conflicts. |
| File secret is unreadable in Docker | Verify the host path exists, ACLs are restricted, Docker Desktop can share the drive, and the non-root container UID has read access. Do not run as root to bypass permissions. |
| Database health/API unavailable | Confirm PostgreSQL is reachable and healthy; API connects before binding. `/api/v1/health` is liveness only, not a database readiness probe. |
| Integration runner refuses to start | Confirm protected test credentials are available to the current Windows identity and target the local admin endpoint. The runner must confirm `approo_test_db` and `approo_test_runtime`; do not bypass its assertions. |
| Swagger UI unavailable | It is mounted only when `NODE_ENV=development`; use the static OpenAPI JSON otherwise. |
| 429 responses | Review endpoint rate limits and client retry/backoff. Limits use an in-memory store per process. |
| Docker engine pipe unavailable | Start Docker Desktop and wait for the engine to become ready, then verify `docker info` before rehearsing. |
