# Database architecture

PostgreSQL stores the transactional application state. Prisma schema is `prisma/schema.prisma`; five ordered migrations are in `prisma/migrations`. The schema currently defines nine application models.

```mermaid
erDiagram
  Department ||--o{ User : contains
  User ||--o{ Request : submits
  RequestType ||--o{ Request : classifies
  RequestType ||--o{ Workflow : configures
  Workflow ||--o{ WorkflowStep : orders
  Workflow ||--o{ Request : governs
  Request ||--o{ Approval : receives
  WorkflowStep ||--o{ Approval : defines
  User ||--o{ Approval : decides
  User ||--o{ Notification : receives
  Request ||--o{ Notification : relates_to
  User ||--o{ AuditLog : performs
```

## Integrity and indexes

UUID primary keys, unique user email/department name/request type name, foreign keys, enums, and unique workflow step order protect core relationships. Requests are indexed by user/status and workflow; approvals by approver/status; notifications by user/read state and creation order; audit entries by entity, actor, action, and time. Notification-to-request deletion uses `SET NULL`; audit user deletion is restricted.

## Runtime and migration roles

The API uses a bounded PostgreSQL pool and query/lock timeouts. Runtime credentials should have only the permissions required by the application. Prisma CLI migration credentials should be separately controlled. The integration runner verifies `approo_test_db` and the dedicated runtime role before test execution and refuses environment-supplied connection overrides.

## Data preservation

The supplied historical baseline is 166 application records across nine tables plus five migration rows. This baseline was not independently queried in this environment. No original data was changed. Backups, integrity checks, and restore rehearsals are required before live activation; see [Docker deployment and rollback](docker-deployment.md).
