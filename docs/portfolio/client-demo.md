# Client demonstration guide

Use only a fresh isolated environment seeded with synthetic users and records. Never demonstrate using personal records or the original local database.

1. Introduce the business problem: request approvals and auditability spread across email and spreadsheets.
2. Show the module map and the 50-operation OpenAPI contract.
3. Start the API and show the liveness endpoint and development-only Swagger UI.
4. Register/login an employee in development, then submit a synthetic request for a configured request type.
5. Show workflow steps and pending approvals; sign in as a manager/admin and approve or reject.
6. Show notification and audit history, then demonstrate role denial and invalid-token handling.
7. Close with automated-test evidence and the bounded local benchmark, explaining its no-database scope.

The protected integration database should only be used through the checked-in safety runner. Do not disclose actual tokens, passwords, database URLs, private credential XML, or screenshots containing them.
