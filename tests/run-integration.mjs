import assert from "node:assert/strict";
import pg from "pg";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const tables = [
  "User", "Department", "RequestType",
  "Workflow", "WorkflowStep", "Request",
  "Approval", "Notification", "AuditLog"
];

const tableList = tables
  .map(name => `public."${name}"`)
  .join(", ");

let admin;
let locked = false;
let cleanupAllowed = false;
let stage = "Credential loading";
const coverageMode = process.argv.includes("--coverage");

function loadCredentials() {

  const command = `
    $ErrorActionPreference = 'Stop'

    $admin = Import-Clixml -LiteralPath (
      Join-Path $env:LOCALAPPDATA 'Approo-db-admin-connection.xml'
    )

    $runtime = Import-Clixml -LiteralPath (
      Join-Path $env:LOCALAPPDATA 'Approo-test-db-credential.xml'
    )

    @{
      adminUrl = $admin.GetNetworkCredential().Password
      runtimeUser = $runtime.UserName
      runtimePassword = $runtime.GetNetworkCredential().Password
    } | ConvertTo-Json -Compress
  `;

  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", command],
    {
      encoding: "utf8",
      windowsHide: true,
      timeout: 15000
    }
  );

  assert.equal(result.status, 0);

  // Credentials remain in process memory.
  // Never print the credential loading output.

  return JSON.parse(result.stdout.trim());
}

async function verifyIdentity() {

  const result = await admin.query(`
    SELECT current_database() AS database,
           current_user AS username,
           rolsuper AS superuser
    FROM pg_roles
    WHERE rolname = current_user
  `);

  const row = result.rows[0];

  assert.equal(row.database, "approo_test_db");
  assert.equal(row.username, "postgres");
  assert.equal(row.superuser, true);
}

async function otherConnections() {

  const result = await admin.query(`
    SELECT COUNT(*)::int AS count
    FROM pg_stat_activity
    WHERE datname = 'approo_test_db'
      AND backend_type = 'client backend'
      AND pid <> pg_backend_pid()
  `);

  return result.rows[0].count;
}

async function verifyEmpty() {

  for (const table of tables) {

    const result = await admin.query(`
      SELECT COUNT(*)::int AS count
      FROM public."${table}"
    `);

    assert.equal(
      result.rows[0].count,
      0,
      `Test table ${table} must be empty`
    );
  }
}

async function cleanup() {

  await verifyIdentity();

  for (let i = 0; i < 50; i++) {

    if (await otherConnections() === 0) break;

    await sleep(100);
  }

  assert.equal(await otherConnections(), 0);

  await admin.query("BEGIN");

  try {

    await admin.query(`
      LOCK TABLE ${tableList}
      IN ACCESS EXCLUSIVE MODE NOWAIT
    `);

    // Only the dedicated test database is affected.
    // All nine related tables are listed explicitly.
    // No CASCADE and no DROP DATABASE.

    await admin.query(`
      TRUNCATE TABLE ${tableList}
    `);

    await admin.query("COMMIT");

  } catch (error) {

    await admin.query("ROLLBACK");
    throw error;
  }

  await verifyEmpty();

  console.log("Synthetic test records: REMOVED");
  console.log("Test database returned to empty state.");
}

try {

  for (const name of [
    "DATABASE_URL",
    "DATABASE_URL_FILE",
    "JWT_SECRET_FILE",
    "APPROO_ADMIN_TEST_URL",
    "APPROO_TEST_MIGRATION_URL",
    "APPROO_TEST_DATABASE_URL",
    "APPROO_TEST_DB_PASSWORD"
  ]) {

    assert.ok(!process.env[name]);
  }

  const credentials = loadCredentials();

  const source = new URL(credentials.adminUrl);

  assert.ok(
    ["localhost", "127.0.0.1", "[::1]"]
      .includes(source.hostname)
  );

  assert.equal(source.pathname, "/approo_db");
  assert.equal(source.username, "postgres");
  assert.equal(source.port || "5432", "5432");

  assert.equal(
    credentials.runtimeUser,
    "approo_test_runtime"
  );

  assert.ok(
    /^[a-f0-9]{64}$/.test(
      credentials.runtimePassword
    )
  );

  const adminUrl = new URL(source);

  adminUrl.hostname = "127.0.0.1";
  adminUrl.port = "5432";
  adminUrl.pathname = "/approo_test_db";
  adminUrl.search = "";
  adminUrl.hash = "";

  const runtimeUrl = new URL(adminUrl);

  runtimeUrl.username = "approo_test_runtime";
  runtimeUrl.password = credentials.runtimePassword;

  stage = "Test database safety guard";

  admin = new pg.Client({
    connectionString: adminUrl.toString(),
    application_name: "approo-integration-runner",
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000
  });

  await admin.connect();
  await verifyIdentity();

  const lock = await admin.query(`
    SELECT pg_try_advisory_lock(
      728413, 120304
    ) AS acquired
  `);

  assert.equal(lock.rows[0].acquired, true);

  locked = true;

  assert.equal(await otherConnections(), 0);

  await verifyEmpty();

  console.log("Integration database: approo_test_db");
  console.log("Runtime role: approo_test_runtime");
  console.log("Empty database safety check: PASS");
  console.log("Concurrent runner protection: PASS");

  const testFiles = fs.readdirSync("tests/integration")
    .filter(name => name.endsWith(".test.mjs"))
    .sort()
    .map(name => `tests/integration/${name}`);

  assert.ok(testFiles.length > 0);

  const coverageArgs = [];

  if (coverageMode) {

    fs.mkdirSync("coverage", { recursive: true });

    testFiles.unshift(
      "tests/unit/security.test.mjs",
      "tests/unit/validation.test.mjs",
      "tests/unit/environment-error.test.mjs",
      "tests/unit/http-security.test.mjs"
    );

    coverageArgs.push(
      "--experimental-test-coverage",
      "--test-coverage-include=src/**/*.ts",
      "--test-coverage-include=src/*.ts",
      "--test-coverage-exclude=src/generated/**",
      "--test-reporter=lcov",
      "--test-reporter-destination=coverage/lcov.info",
      "--test-reporter=./tests/helpers/coverage-reporter.mjs",
      "--test-reporter-destination=coverage/summary.json"
    );
  }

  stage = "Integration test execution";

  cleanupAllowed = true;

  // The test process receives the restricted runtime
  // credentials, not the administrator connection URL.

  const testEnvironment = { ...process.env };
  delete testEnvironment.DATABASE_URL_FILE;
  delete testEnvironment.JWT_SECRET_FILE;

  const result = spawnSync(
    process.execPath,
    [
      "--import", "tsx",
      "--test",
      "--test-concurrency=1",
      ...coverageArgs,
      ...testFiles
    ],
    {
      env: {
        ...testEnvironment,
        NODE_ENV: "test",
        DATABASE_URL: runtimeUrl.toString(),
        JWT_SECRET: randomBytes(32).toString("hex"),
        CORS_ALLOWED_ORIGINS: "",
        APPROO_INTEGRATION_RUN: randomUUID()
      },
      stdio: "inherit",
      timeout: 180000
    }
  );

  if (coverageMode) {
    const report = JSON.parse(
      fs.readFileSync("coverage/summary.json", "utf8")
    );

    console.log("\nAPPROO COVERAGE SUMMARY");
    console.log("======================");
    console.log("Total tests:", report.tests.tests);
    console.log("Passed:", report.tests.passed);
    console.log("Failed:", report.tests.failed);
    console.log("Skipped:", report.tests.skipped);
    console.log("Cancelled:", report.tests.cancelled);

    console.log(
      "Line coverage:",
      report.totals.coveredLinePercent.toFixed(2) + "%"
    );

    console.log(
      "Branch coverage:",
      report.totals.coveredBranchPercent.toFixed(2) + "%"
    );

    console.log(
      "Function coverage:",
      report.totals.coveredFunctionPercent.toFixed(2) + "%"
    );

    assert.equal(report.success, true);
    assert.equal(report.tests.failed, 0);
    assert.equal(report.tests.skipped, 0);
    assert.equal(report.tests.cancelled, 0);
    assert.ok(report.tests.tests >= 174);

    assert.ok(report.totals.totalLineCount > 0);
    assert.ok(report.totals.totalBranchCount > 0);
    assert.ok(report.totals.totalFunctionCount > 0);

    assert.ok(report.totals.coveredLinePercent >= 95);
    assert.ok(report.totals.coveredBranchPercent >= 85);
    assert.ok(report.totals.coveredFunctionPercent >= 95);
  }

  assert.equal(
    result.status,
    0,
    "Integration tests did not complete successfully"
  );

} catch (error) {

  console.error(
    "Integration runner failed at:", stage
  );

  if (
    typeof error?.code === "string" &&
    /^[A-Z0-9_]{4,24}$/.test(error.code)
  ) {
    console.error("Safe error code:", error.code);
  }

  process.exitCode = 1;

} finally {

  if (admin) {

    try {

      if (cleanupAllowed) {
        await cleanup();
      }

    } catch {

      console.error(
        "Test database cleanup requires review."
      );

      process.exitCode = 1;

    } finally {

      try {

        if (locked) {
          await admin.query(`
            SELECT pg_advisory_unlock(
              728413, 120304
            )
          `);
        }

      } finally {

        await admin.end();
      }
    }
  }
}

if (!process.exitCode) {
  console.log("INTEGRATION TEST RUN COMPLETED");
}
