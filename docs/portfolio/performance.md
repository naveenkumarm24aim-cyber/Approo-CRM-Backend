# Performance verification

## Latest verified results - December 18, 2026

| Metric | Round 1 | Round 2 | Round 3 |
|---|---:|---:|---:|
| Successful requests | 40/40 | 40/40 | 40/40 |
| Failed requests | 0 | 0 | 0 |
| Invalid tokens rejected | 10/10 | 10/10 | 10/10 |
| P50 latency (ms) | 44.21 | 52.61 | 48.84 |
| P95 latency (ms) | 46.11 | 53.63 | 50.38 |
| Requests per second | 768.00 | 643.91 | 703.36 |

## Consolidated results

- Measured health requests: 120/120 successful.
- Invalid authentication requests: 30/30 rejected.
- Failed requests: 0.
- Mean round P50 latency: 48.55 ms.
- Mean round P95 latency: 50.04 ms.
- Mean round throughput: 705.09 requests per second.
- Peak measured throughput: 768 requests per second.

## Reproduction

Run:

    node --import tsx scripts/benchmark-local.mjs

The benchmark uses synthetic configuration, an ephemeral
loopback HTTP server and no database connection.

These results measure local HTTP middleware and liveness
performance. Database-backed throughput, sustained workloads,
production TLS and resource utilization were not measured.

These measurements are not a production capacity guarantee.