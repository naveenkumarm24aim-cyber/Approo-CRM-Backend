import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.DATABASE_URL =
  "postgresql://unit_test:unit_test@127.0.0.1:1/approo_unit_test";
process.env.CORS_ALLOWED_ORIGINS = "";

const { parseEnvironment } =
  await import("../../src/config/env.ts");
const { errorHandler } =
  await import("../../src/middlewares/error.middleware.ts");

function validEnvironment(overrides = {}) {
  return {
    DATABASE_URL: "postgresql://user:pass@localhost:5432/approo",
    JWT_SECRET: "s".repeat(32),
    NODE_ENV: "test",
    PORT: "3000",
    CORS_ALLOWED_ORIGINS: "",
    ...overrides
  };
}

test("ENV01 - valid configuration normalizes and freezes origins", () => {
  const config = parseEnvironment(validEnvironment({
    CORS_ALLOWED_ORIGINS:
      "https://app.example.com, https://app.example.com"
  }));

  assert.equal(config.PORT, 3000);
  assert.deepEqual(config.CORS_ALLOWED_ORIGINS, [
    "https://app.example.com"
  ]);
  assert.ok(Object.isFrozen(config));
  assert.ok(Object.isFrozen(config.CORS_ALLOWED_ORIGINS));
});

test("ENV02 - development defaults and empty origins are distinct", () => {
  const defaults = parseEnvironment(validEnvironment({
    NODE_ENV: "development",
    CORS_ALLOWED_ORIGINS: undefined
  }));
  const explicitlyEmpty = parseEnvironment(validEnvironment({
    NODE_ENV: "development",
    CORS_ALLOWED_ORIGINS: ""
  }));

  assert.equal(defaults.CORS_ALLOWED_ORIGINS.length, 4);
  assert.deepEqual(explicitlyEmpty.CORS_ALLOWED_ORIGINS, []);
});

test("ENV03 - invalid URL, secret, mode, and port are rejected", () => {
  const cases = [
    [{ DATABASE_URL: "not-a-url" }, /DATABASE_URL/],
    [{ DATABASE_URL: "https://user:pass@example.com/db" }, /DATABASE_URL/],
    [{ DATABASE_URL: " postgresql://u:p@localhost/db" }, /DATABASE_URL/],
    [{ JWT_SECRET: "short" }, /JWT_SECRET/],
    [{ NODE_ENV: "staging" }, /NODE_ENV/],
    [{ PORT: "0" }, /PORT/],
    [{ PORT: "65536" }, /PORT/],
    [{ PORT: "3.5" }, /PORT/],
    [{ PORT: " 3000" }, /PORT/]
  ];

  for (const [overrides, expected] of cases) {
    assert.throws(
      () => parseEnvironment(validEnvironment(overrides)),
      expected
    );
  }
});

test("ENV04 - invalid and insecure production origins are rejected", () => {
  for (const origin of [
    "not-an-origin",
    "https://example.com/path",
    "ftp://example.com",
    "http://example.com"
  ]) {
    assert.throws(
      () => parseEnvironment(validEnvironment({
        NODE_ENV: "production",
        CORS_ALLOWED_ORIGINS: origin
      })),
      /CORS_ALLOWED_ORIGINS/
    );
  }
});

function responseHarness(headersSent = false) {
  const calls = { headers: {}, status: undefined, body: undefined, destroyed: false };
  return {
    calls,
    res: {
      headersSent,
      setHeader(name, value) { calls.headers[name] = value; },
      status(value) { calls.status = value; return this; },
      json(value) { calls.body = value; return this; },
      destroy() { calls.destroyed = true; }
    }
  };
}

test("ERR01 - request parsing errors map to safe client responses", () => {
  const cases = [
    [{ type: "entity.parse.failed", status: 400 }, 400, "Malformed JSON request"],
    [{ type: "entity.too.large", status: 413 }, 413, "Request body too large"],
    [{ type: "encoding.unsupported", status: 415 }, 415, "Unsupported request encoding"],
    [{ type: "charset.unsupported", status: 415 }, 415, "Unsupported request encoding"],
    [{ type: "request.aborted", status: 400 }, 400, "Invalid request body"],
    [{ type: "request.size.invalid", status: 400 }, 400, "Invalid request body"]
  ];

  for (const [error, status, message] of cases) {
    const { res, calls } = responseHarness();
    errorHandler(error, {}, res, () => {});
    assert.equal(calls.status, status);
    assert.deepEqual(calls.body, { success: false, message });
    assert.equal(calls.headers["Cache-Control"], "no-store");
  }
});

test("ERR02 - unknown errors hide details and log a safe event", () => {
  const originalError = console.error;
  const logged = [];
  try {
    console.error = (...args) => logged.push(args);
    for (const error of [new Error("secret database detail"), "primitive failure"]) {
      const { res, calls } = responseHarness();
      errorHandler(error, {}, res, () => {});
      assert.equal(calls.status, 500);
      assert.deepEqual(calls.body, {
        success: false,
        message: "Internal server error"
      });
      assert.equal(JSON.stringify(calls.body).includes("secret"), false);
    }
  } finally {
    console.error = originalError;
  }

  assert.equal(logged.length, 2);
  assert.equal(JSON.parse(logged[0][0]).event, "UNHANDLED_REQUEST_ERROR");
});

test("ERR03 - errors after headers are sent destroy the response", () => {
  const { res, calls } = responseHarness(true);
  const originalError = console.error;
  const logged = [];
  try {
    console.error = (...args) => logged.push(args);
    errorHandler("late failure", {}, res, () => {});
  } finally {
    console.error = originalError;
  }

  assert.equal(calls.destroyed, true);
  assert.equal(calls.body, undefined);
  assert.equal(logged.length, 1);
});
