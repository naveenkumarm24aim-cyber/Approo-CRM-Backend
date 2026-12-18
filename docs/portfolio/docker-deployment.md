# Docker deployment and rollback

`compose.yaml` describes the existing local stack. `compose.secrets.yaml` describes an isolated candidate with its own project name, volume, networks, external secret files, and loopback API port `18081`. The candidate API image is built from current source with `docker build --tag approo-api:secrets-candidate .`; this preserves the original image tag. The DB uses the existing hardened PostgreSQL image.

## Candidate rehearsal results

The isolated rehearsal used `approo-secrets-candidate-db-1` and `approo-secrets-candidate-api-1`, separate project-prefixed networks and a separate volume. The DB remained on the internal candidate network and had no published host port. The API was exposed only on `127.0.0.1:18081`.

Synthetic PostgreSQL initialization and SCRAM password authentication succeeded for the admin and restricted runtime roles. The five checked-in SQL migration files were applied to the candidate through in-container `psql`; the Prisma CLI migration ledger was not run. The API connected as the runtime role. File-backed DB URL/JWT login, `/auth/me`, DB-backed request listing, invalid-token rejection, employee/admin denial, production registration lockout, health, HSTS, request ID, and production docs restriction passed.

The candidate API and DB ran non-root, with read-only root filesystems, dropped capabilities, no-new-privileges, an internal database network, and a 256-process API limit. Secret values were absent from Docker container metadata; only file paths appeared. Compose ignored `mode: 0400` and mounted read-only root-owned `0555` secret files. They were readable by the intended non-root IDs, but also by an unrelated container UID. Windows source ACLs restricted host-side file access. This behavior must be considered before production use.

## Prepare a fresh rehearsal

1. Build the candidate API image from source.
2. Create a secret directory outside the repository and restrict ACLs to the service operator and Docker Desktop account.
3. Use synthetic DB admin/runtime passwords and a synthetic JWT value; never reuse real credentials.
4. Set `APPROO_POSTGRES_PASSWORD_FILE`, `APPROO_DATABASE_URL_FILE`, and `APPROO_JWT_SECRET_FILE` to those protected file paths.
5. Verify candidate volume/network/container names, start only the candidate project, and check file readability as the service UIDs.
6. Verify health, authentication, DB access, headers, and config metadata. Do not infer encrypted-vault guarantees from Compose file secrets.

## Original service and rollback

The original `approo-local-db-1` and `approo-local-api-1` were started in their existing configuration without recreation. Original volume `approo-local_postgres_data` remains intact. A live secret-configuration replacement still requires explicit approval.

Before any approved replacement, take a fresh database backup, verify its integrity and restore readability in an isolated location, and record table counts/fingerprints. If the new configuration fails, restore the prior Compose/image configuration and recreate only the approved application containers. Keep the database volume intact and compare the baseline. Do not restore over the original database without a separate recovery decision. Switching delivery methods alone does not require password rotation; JWT-key rotation invalidates prior tokens.
