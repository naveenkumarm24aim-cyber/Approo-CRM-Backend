# System architecture

## Business problem and solution

Organizations often handle internal purchase, access, leave, and operational requests through email or spreadsheets. That obscures ownership, approval order, and decision history. Approo provides a versioned HTTP API backed by relational records, configurable workflow steps, role-aware approvals, notifications, and audit history.

## Objectives and scope

- Submit and manage requests tied to a request type and workflow.
- Enforce ordered manager/administrator approval decisions.
- Manage users, roles, departments, and request types.
- Provide notification, audit, and analytics endpoints.
- Validate inputs and keep business logic behind route/controller/service boundaries.

## Components

```mermaid
flowchart LR
  Client[Web or API client] -->|HTTPS in deployment| Express[Express API]
  Express --> Middleware[Security, request IDs, rate limits, validation]
  Middleware --> Routes[Versioned routes]
  Routes --> Controllers[Controllers]
  Controllers --> Services[Business services]
  Services --> Prisma[Prisma 7 adapter]
  Prisma --> PostgreSQL[(PostgreSQL)]
  Express -. development only .-> Swagger[Swagger UI]
```

## Request lifecycle

The request logging middleware assigns a server-generated UUID and starts a monotonic timer. Helmet/security headers, API no-store caching, rate limits, CORS, and JSON parsing run before versioned routes. Controllers validate payloads, call services, and return a consistent success envelope. Errors pass through the safe error handler. Completion logs include method, status, duration, and request ID; request bodies, tokens, and credentials are not part of the HTTP log record.

## Authentication lifecycle

Registration is disabled in production. Login verifies the stored password hash and issues a signed JWT containing the user identity and token version. Protected routes verify the signature and expiry, reload the user, check active status and token version, and then apply route-specific role authorization. Password changes advance token version so existing tokens stop working.

## Approval lifecycle

An employee submits a request for a request type. The service selects an active matching workflow and creates approval records for its ordered steps. An authorized manager or administrator acts on the current pending approval. Approval advances to the next step or completes the request; rejection closes the request. Notifications and audit events record business outcomes.

```mermaid
stateDiagram-v2
  [*] --> PENDING: employee submits
  PENDING --> PENDING: step approved, next step exists
  PENDING --> APPROVED: final step approved
  PENDING --> REJECTED: approver rejects
  PENDING --> CANCELLED: requester cancels
```

## Technology selection

The repository uses TypeScript for compile-time checks, Express for HTTP routing, PostgreSQL for relational integrity and transactions, Prisma for schema/migration/client management, and Zod for request validation. OpenAPI provides a portable API contract. Docker Compose describes a hardened local deployment. These are descriptions of the implemented stack, not comparative claims against alternatives.

## Operational boundary

The server connects to PostgreSQL before listening. `GET /api/v1/health` is currently a liveness response; it does not check database readiness. A separate readiness endpoint and runtime DB health monitoring are not implemented. Startup and graceful shutdown emit structured lifecycle events.
