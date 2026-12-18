# API guide

The API is versioned under `/api/v1`. The canonical OpenAPI 3.1 contract is [`docs/openapi.json`](../openapi.json) and describes **50 operations across 39 paths**. It includes schemas, validation constraints, response examples, and security requirements. Rebuild/review the contract whenever route behavior changes.

## Module map

| Module | Route prefix | Capability |
|---|---|---|
| Health | `/health` | Process liveness |
| Authentication | `/auth` | Register (non-production only), login, current user, password change, role probes |
| Users | `/users` | User administration and role/status/department management |
| Departments | `/departments` | Department CRUD |
| Request types | `/request-types` | Request classification CRUD |
| Workflows | `/workflows` | Workflow definitions and ordered steps |
| Requests | `/requests` | Submit, list, inspect, update, cancel |
| Approvals | `/approvals` | Pending work, approve, reject |
| Notifications | `/notifications` | List and read state |
| Audit | `/audit-logs` | Filtered audit history |
| Analytics | `/analytics` | Date-filtered operational summaries |

Most business routes require `Authorization: Bearer <JWT>`. Manager/administrator actions apply role checks. Request and response examples are synthetic. Error envelopes avoid internal details; API responses include `Cache-Control: no-store` and `X-Request-ID`.

## Local exploration

Run in development mode and open `http://localhost:5000/docs`. Swagger UI is deliberately unavailable in production. For a portable contract, import `docs/openapi.json` into an OpenAPI viewer.
