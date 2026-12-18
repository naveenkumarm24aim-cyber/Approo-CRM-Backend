# Approo client demonstration package

This package contains sanitized project information and synthetic examples. It includes no private DB records, database dumps, real environment files, credential XML, tokens, or private keys.

## Project snapshot

Approo provides an API for configurable multi-step business approvals. It demonstrates typed REST APIs, input validation, JWT authentication, role authorization, relational data modeling, workflow transitions, notifications, and audit history.

## Verification summary

- OpenAPI 3.1: 50 operations across 39 paths.
- Latest owner-verified regression run: 177 passed, 0 failed, 0 skipped, 0 cancelled.
- Coverage: 96.15% line, 85.74% branch, 99.40% function.
- Original application DB: 166 rows across nine tables and five completed migrations; read-only counts matched the historical baseline.
- Isolated Docker candidate: DB and API health, file-backed URL/JWT login, authorization, invalid token, and production restrictions verified.
- Production dependency audit: zero vulnerabilities reported.

These values are detailed in [verification evidence](../docs/portfolio/automated-testing.md). Coverage results were supplied by the project owner after manual PowerShell execution; they were not rerun in this session.

## Guides and assets

- [Overview and architecture](../docs/portfolio/architecture.md)
- [Database architecture](../docs/portfolio/database.md)
- [API guide](../docs/portfolio/api.md)
- [OpenAPI specification](../docs/openapi.json)
- [Installation](../docs/portfolio/installation.md)
- [Environment configuration](../docs/portfolio/environment.md)
- [Security architecture](../docs/portfolio/security.md)
- [Docker and rollback](../docs/portfolio/docker-deployment.md)
- [Automated testing](../docs/portfolio/automated-testing.md)
- [Performance check](../docs/portfolio/performance.md)
- [Client demo guide](../docs/portfolio/client-demo.md)
- [Troubleshooting](../docs/portfolio/troubleshooting.md)

Configuration templates at the repository root contain placeholders or file paths only: `.env.example`, `.env.docker.example`, and `.env.docker.secrets.example`. Never include `.env`, `.env.docker`, local credential XML, DB dumps, `node_modules`, or private keys in a client handoff.

## Client introduction

Approo demonstrates a backend that takes internal approvals out of email and spreadsheets and gives each request a validated, role-aware, auditable workflow. It includes a relational model, configurable approval steps, authentication and authorization, an OpenAPI contract, automated tests, and a hardened local Docker setup. Runtime verification results and known deployment caveats are documented transparently; this is a portfolio demonstration, not an activated production service.
