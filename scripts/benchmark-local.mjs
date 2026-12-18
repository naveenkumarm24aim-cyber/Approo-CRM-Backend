import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { performance } from "node:perf_hooks";

// This bounded check exercises only the local HTTP middleware and liveness
// route. It uses synthetic configuration and never connects to PostgreSQL.
process.env.NODE_ENV = "test";
process.env.DATABASE_URL =
  "postgresql://synthetic:synthetic@127.0.0.1:1/approo_benchmark";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.PORT = "3000";
process.env.CORS_ALLOWED_ORIGINS = "";

const originalLog = console.log;
console.log = () => {};

const { default: app } = await import("../src/app.ts");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");

const base = `http://127.0.0.1:${server.address().port}`;
const latencies = [];
let successful = 0;
let failed = 0;
let authRejected = 0;

try {
  for (let index = 0; index < 5; index += 1) {
    const response = await fetch(`${base}/api/v1/health`);
    if (response.status !== 200) failed += 1;
    await response.arrayBuffer();
  }

  const started = performance.now();
  const checks = await Promise.all(
    Array.from({ length: 40 }, async () => {
      const requestStarted = performance.now();
      const response = await fetch(`${base}/api/v1/health`);
      await response.arrayBuffer();
      latencies.push(performance.now() - requestStarted);
      return response.status;
    })
  );
  const elapsedMs = performance.now() - started;
  successful = checks.filter(status => status === 200).length;
  failed += checks.length - successful;

  for (let index = 0; index < 10; index += 1) {
    const response = await fetch(`${base}/api/v1/requests`, {
      headers: { Authorization: "Bearer invalid.synthetic.token" }
    });
    await response.arrayBuffer();
    if (response.status === 401) authRejected += 1;
    else failed += 1;
  }

  latencies.sort((left, right) => left - right);
  const percentile = fraction =>
    latencies[Math.max(0, Math.ceil(fraction * latencies.length) - 1)];

  originalLog(JSON.stringify({
    scope: "local HTTP middleware + liveness endpoint; synthetic config; no database",
    warmupRequests: 5,
    measuredHealthRequests: checks.length,
    successfulHealthRequests: successful,
    failedRequests: failed,
    invalidAuthenticationRequests: 10,
    invalidAuthenticationRejected: authRejected,
    latencyMs: {
      p50: Number(percentile(0.50).toFixed(2)),
      p95: Number(percentile(0.95).toFixed(2))
    },
    measuredThroughputRequestsPerSecond:
      Number((checks.length / (elapsedMs / 1000)).toFixed(2))
  }, null, 2));

  if (successful !== checks.length || failed !== 0 || authRejected !== 10) {
    process.exitCode = 1;
  }
} finally {
  await new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  });
}
