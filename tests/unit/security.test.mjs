import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";

// Isolated unit-test environment.
// No real database connection is required.

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.DATABASE_URL =
  "postgresql://unit_test:unit_test@127.0.0.1:1/approo_unit_test";
process.env.CORS_ALLOWED_ORIGINS = "";

const { generateToken, verifyToken } =
  await import("../../src/utils/jwt.ts");

const { hashPassword, comparePassword } =
  await import("../../src/utils/password.ts");

const { logEvent, withRequestId } =
  await import("../../src/utils/logger.ts");

const { authConfig } =
  await import("../../src/config/auth.ts");

const userId = randomUUID();
const tokenVersion = 3;

function signFixture(overrides = {}, secret = authConfig.jwtSecret) {

  const now = Math.floor(Date.now() / 1000);

  return jwt.sign({
    sub: userId,
    tokenVersion,
    iss: "approo-api",
    aud: "approo-client",
    iat: now,
    exp: now + 3600,
    ...overrides
  }, secret, {
    algorithm: "HS256"
  });
}

// ========================================
// JWT UNIT TESTS
// ========================================

test("UT01 - Valid JWT round trip", () => {

  const token = generateToken(userId, tokenVersion);

  assert.deepEqual(
    verifyToken(token),
    { userId, tokenVersion }
  );

  const decoded = jwt.decode(token);

  assert.equal(decoded.iss, "approo-api");
  assert.equal(decoded.aud, "approo-client");
  assert.ok(decoded.exp > decoded.iat);
});

test("UT02 - Invalid user identity rejected", () => {

  assert.throws(() =>
    generateToken("invalid-user", 0)
  );
});

test("UT03 - Invalid token versions rejected", () => {

  for (const version of [-1, 1.5, NaN, Infinity]) {

    assert.throws(() =>
      generateToken(userId, version)
    );
  }
});

test("UT04 - Malformed and oversized JWT rejected", () => {

  for (const token of [
    "",
    "invalid-token",
    "x".repeat(4097)
  ]) {

    assert.throws(() => verifyToken(token));
  }
});

test("UT05 - Incorrect JWT signature rejected", () => {

  const wrongSecret = randomBytes(32).toString("hex");

  assert.throws(() =>
    verifyToken(signFixture({}, wrongSecret))
  );
});

test("UT06 - Expired JWT rejected", () => {

  const now = Math.floor(Date.now() / 1000);

  const token = signFixture({
    iat: now - 3600,
    exp: now - 60
  });

  assert.throws(() => verifyToken(token));
});

test("UT07 - Incorrect issuer and audience rejected", () => {

  assert.throws(() =>
    verifyToken(signFixture({
      iss: "untrusted-api"
    }))
  );

  assert.throws(() =>
    verifyToken(signFixture({
      aud: "untrusted-client"
    }))
  );
});

test("UT08 - Tampered JWT signature rejected", () => {

  const parts =
    generateToken(userId, tokenVersion).split(".");

  parts[2] =
    (parts[2][0] === "A" ? "B" : "A") +
    parts[2].slice(1);

  assert.throws(() =>
    verifyToken(parts.join("."))
  );
});

// ========================================
// PASSWORD UNIT TESTS
// ========================================

test("UT09 - Password hashing and verification", async () => {

  const password = randomBytes(24).toString("hex");
  const hash = await hashPassword(password);

  assert.ok(hash !== password);
  assert.equal(hash.length, 60);
  assert.equal(bcrypt.getRounds(hash), 12);

  assert.equal(
    await comparePassword(password, hash),
    true
  );

  assert.equal(
    await comparePassword("incorrect-password", hash),
    false
  );
});

test("UT10 - Password salts are unique", async () => {

  const password = randomBytes(24).toString("hex");

  const first = await hashPassword(password);
  const second = await hashPassword(password);

  assert.ok(first !== second);
});

test("UT11 - Short passwords rejected", async () => {

  await assert.rejects(
    () => hashPassword("short")
  );

  await assert.rejects(
    () => hashPassword("a".repeat(11))
  );
});

test("UT12 - Password byte limit enforced", async () => {

  await assert.rejects(
    () => hashPassword("a".repeat(73))
  );

  await assert.rejects(
    () => hashPassword("\u00E9".repeat(37))
  );
});

test("UT13 - Invalid comparison input rejected", async () => {

  const hash = await hashPassword(
    randomBytes(24).toString("hex")
  );

  assert.equal(
    await comparePassword("", hash),
    false
  );

  assert.equal(
    await comparePassword("a".repeat(73), hash),
    false
  );
});

// ========================================
// STRUCTURED LOGGER UNIT TESTS
// ========================================

test("UT14 - Unknown logging events rejected", () => {

  const originalLog = console.log;
  const originalError = console.error;
  const captured = [];

  try {

    console.log = (...args) => captured.push(args);
    console.error = (...args) => captured.push(args);

    logEvent("UNKNOWN_TEST_EVENT");

  } finally {

    console.log = originalLog;
    console.error = originalError;
  }

  assert.equal(captured.length, 0);
});

test("UT15 - Correlated structured log", () => {

  const originalError = console.error;
  const captured = [];
  const requestId = randomUUID();

  try {

    console.error = (...args) => captured.push(args);

    withRequestId(requestId, () => {
      logEvent("UNHANDLED_REQUEST_ERROR");
    });

  } finally {

    console.error = originalError;
  }

  assert.equal(captured.length, 1);
  assert.equal(captured[0].length, 1);

  const entry = JSON.parse(captured[0][0]);

  assert.equal(entry.service, "approo-api");
  assert.equal(entry.level, "error");
  assert.equal(entry.event, "UNHANDLED_REQUEST_ERROR");
  assert.equal(entry.requestId, requestId);

  assert.deepEqual(
    Object.keys(entry).sort(),
    [
      "event",
      "level",
      "requestId",
      "service",
      "timestamp"
    ]
  );
});

test("UT16 - Invalid request context rejected", () => {

  assert.throws(() =>
    withRequestId("invalid-request-id", () => {})
  );
});