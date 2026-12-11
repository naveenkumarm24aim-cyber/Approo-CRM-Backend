# Approo Docker Security Verification Report

## 1. Executive Summary

Project: Approo Backend API
Version: 1.0.0
Assessment date: 2026-12-11
Assessment scope: Local Docker runtime image
Release status: Local development candidate

The Approo Docker runtime was hardened through targeted
build-tool exclusion, operating system package upgrades,
non-root execution and runtime compatibility verification.

## 2. Container Architecture

- Multi-stage Docker build
- Node.js 24.24.0 runtime
- Debian Bookworm Slim runtime
- Linux AMD64 architecture
- Non-root runtime user: UID 1000
- dumb-init process management
- Application port: 5000
- Compiled JavaScript application
- Custom-generated Prisma Client

## 3. Vulnerability Assessment

Scanner: Docker Scout v1.28.0

| Severity | Original | Hardened |
| --- | ---: | ---: |
| Critical | 3 | 0 |
| High | 52 | 8 |
| Medium | 25 | 7 |
| Low | 46 | 43 |
| Total | 126 | 58 |
| Fixable critical/high | 47 | 0 |

Total vulnerability reduction: 53.97%.
Critical vulnerability reduction: 100%.
High vulnerability reduction: 84.62%.
Fixable critical/high reduction: 100%.

These results reflect the scanner findings on the
assessment date and do not guarantee future security.

## 4. Root Cause Analysis

The original image retained a native TypeScript compiler
through optional peer dependencies.

The compiler contained vulnerable Go standard library
and golang.org/x/text components.

The original Node.js base image also contained a global
npm installation with vulnerable tar dependencies.

Additional findings were associated with Debian packages.

## 5. Security Remediation

- Excluded the TypeScript compiler from runtime artifacts.
- Excluded the global npm installation from runtime.
- Used a separate Debian runtime stage.
- Applied available Debian package upgrades.
- Retained required production dependencies.
- Preserved generated Prisma Client compatibility.
- Enforced non-root execution.
- Excluded local environment and Git files.
- Used dumb-init for container process management.
- Used an isolated, tracked-file build context for the candidate.

## 6. Remaining High Vulnerabilities

| Package | CVE | Fix reported |
| --- | --- | --- |
| glibc | CVE-2026-146838 | No |
| glibc | CVE-2026-84243 | No |
| glibc | CVE-2026-146837 | No |
| OpenSSL | CVE-2026-107493 | No |
| OpenSSL | CVE-2026-84786 | No |
| OpenSSL | CVE-2026-107496 | No |
| zlib | CVE-2026-76844 | No |
| Perl | CVE-2026-148636 | No |

No fixed version was listed by Docker Scout during
the assessment.

Applicability, exposure and mitigation require review.
These findings have not been formally risk-accepted.

## 7. Runtime Verification

- Isolated runtime verification: 10/10 groups passed.
- Production dependencies available: 12/12.
- Generated Prisma Client initialization: Passed.
- Compiled application module import: Passed.
- OpenAPI operations verified: 50.
- Dockerfile adoption: 8/8 groups passed.
- Local PostgreSQL service preserved.
- No database migration executed.

Historical application test baseline:
- Unit tests: 71/71 passed.
- Integration tests: 43/43 passed.
- Total: 114/114 passed.

The historical tests were not rerun against the
hardened container during isolated verification.

## 8. Image Optimization

| Metric | Original | Hardened |
| --- | ---: | ---: |
| Reported disk usage | 860 MB | 809 MB |
| Content size | 194 MB | 187 MB |
| Indexed packages | 532 | 381 |

Package inventory reduction: 28.38%.
Reported disk usage reduction: approximately 5.93%.

## 9. Supply Chain and License Compliance

Docker Scout quickview reported 5/7 policies met
with a health score of B (78%).

The experimental policy command reported 3/7
policies met, three missing-data policies,
and a health score of D (50%).

The difference does not establish an increase
in vulnerability findings.

Outstanding actions:
- Review third-party license obligations.
- Verify Node.js license notice availability.
- Generate software bill of materials attestations.
- Generate build provenance attestations.
- Pin the runtime base image digest.
- Verify build context and image-layer secret safety.
- Establish continuous vulnerability monitoring.

## 10. Verified Image Identity

Image tag: approo-api:1.0.0-hardened

Image ID:
sha256:49de349e1eda430e5759a5c8686f599777bf297590bab83c7c1ca4d9de8e1e8f

Dockerfile SHA256:
AA00B6A6B6D3728ADEA815419EF1C20159D0693039123C51FF3BF8E68BEFB6A1

## 11. Release Decision

The hardened Dockerfile is adopted for continued
local development and container integration testing.

Public production deployment is not yet approved.

Required before production release:
- Residual vulnerability risk assessment.
- Live database connectivity testing.
- Container integration and regression testing.
- License compliance review.
- Supply chain verification.
- Secure networking and secret management.
- Fresh vulnerability assessment of the release image.
