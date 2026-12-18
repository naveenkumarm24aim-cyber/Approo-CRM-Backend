# Automated testing report

## Latest verified evidence

| Check | Result |
|---|---|
| Combined suite | PASS - 177 passed, 0 failed, 0 skipped, 0 cancelled (owner-verified in Windows PowerShell) |
| Coverage | PASS - 96.15% line, 85.74% branch, 99.40% function (same run) |
| Integration isolation | PASS - dedicated `approo_test_db`, runtime role verification, concurrent-runner guard, and synthetic-record cleanup (same run) |
| TypeScript and production build | PASS - owner-reported and independently rerun; the current-source Docker candidate image also built successfully |
| Current-session unit run | PASS - 102 passed, 0 failed, 0 skipped, 0 cancelled |
| `git diff --check` | PASS |

The latest combined regression was executed by the project owner after the secret-reader and security-test corrections. All 177 tests passed, including 102 unit tests. The isolated test database was returned to its empty state.

## Original database read-only baseline

The original `approo_app_db` was queried with SELECT-only statements as `approo_docker_admin`. Counts matched the historical baseline: Approval 29, AuditLog 52, Department 1, Notification 34, Request 21, RequestType 5, User 8, Workflow 6, WorkflowStep 10. That is **166 application records across nine tables**, plus **five completed Prisma migration records**. No original data was modified. SHA-256 data fingerprints were not captured.

## Candidate rehearsal

The isolated candidate used synthetic secrets and a separate database volume. The five checked-in SQL migration files were applied to that candidate DB through `psql` inside its container. The Prisma CLI migration ledger workflow was not run; the candidate does not represent a production migration record.

Unit tests cover validation, authentication utilities, HTTP security behavior, and environment parsing. The manually verified integration runner used synthetic records against the dedicated test DB and cleaned only that DB after its safety checks.
