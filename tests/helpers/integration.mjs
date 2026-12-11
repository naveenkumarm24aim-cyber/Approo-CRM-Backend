import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { once } from "node:events";
import bcrypt from "bcryptjs";

assert.equal(process.env.NODE_ENV, "test");

assert.match(
  process.env.APPROO_INTEGRATION_RUN ?? "",
  /^[0-9a-f-]{36}$/i
);

const url = new URL(process.env.DATABASE_URL);

assert.ok(
  url.protocol === "postgresql:" &&
  url.hostname === "127.0.0.1" &&
  url.port === "5432" &&
  url.pathname === "/approo_test_db" &&
  url.username === "approo_test_runtime" &&
  url.search === ""
);

const { prisma } =
  await import("../../src/config/database.ts");

const { default: app } =
  await import("../../src/app.ts");

const { generateToken } =
  await import("../../src/utils/jwt.ts");

const { hashPassword } =
  await import("../../src/utils/password.ts");

export { prisma, generateToken };

let server;
let base;

export function fixtureEmail() {

  return `test-${randomUUID()}@example.com`;
}

export function fixturePassword() {

  return randomBytes(24).toString("hex");
}

export async function startTestApp() {

  await prisma.$connect();

  const identity = await prisma.$queryRaw`
    SELECT
      CAST(current_user AS TEXT) AS username,
      CAST(current_database() AS TEXT) AS database
  `;

  assert.equal(
    identity[0].username,
    "approo_test_runtime"
  );

  assert.equal(
    identity[0].database,
    "approo_test_db"
  );

  server = app.listen(0, "127.0.0.1");

  await once(server, "listening");

  base =
    `http://127.0.0.1:${server.address().port}/api/v1`;
}

export async function stopTestApp() {

  try {

    if (server?.listening) {

      await new Promise((resolve, reject) => {

        server.close(error =>
          error ? reject(error) : resolve()
        );

        server.closeAllConnections();
      });
    }

  } finally {

    await prisma.$disconnect();
  }
}

export async function seedUser(
  role = "EMPLOYEE",
  departmentId
) {

  const password = fixturePassword();

  const user = await prisma.user.create({
    data: {
      name: `Synthetic ${role}`,
      email: fixtureEmail(),
      password: await hashPassword(password),
      role,
      isActive: true,
      ...(departmentId ? { departmentId } : {})
    }
  });

  return {
    id: user.id,
    email: user.email,
    password,
    role: user.role,
    tokenVersion: user.tokenVersion,
    token: generateToken(
      user.id,
      user.tokenVersion
    )
  };
}

export function assertPublicData(value) {

  if (value === null || typeof value !== "object") {
    return;
  }

  for (const [key, child] of Object.entries(value)) {

    assert.ok(
      !["password", "passwordhash"]
        .includes(key.toLowerCase()),
      "Password field exposed"
    );

    assertPublicData(child);
  }
}

export async function api(
  path,
  method,
  expected,
  token,
  payload
) {

  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token
        ? { Authorization: `Bearer ${token}` }
        : {}),
      ...(payload !== undefined
        ? { "Content-Type": "application/json" }
        : {})
    },
    body: payload === undefined
      ? undefined
      : JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  });

  assert.equal(
    response.status,
    expected,
    `${method} ${path} HTTP status`
  );

  assert.equal(
    response.headers.get("cache-control"),
    "no-store"
  );

  assert.ok(
    response.headers.get("x-request-id")
  );

  const body = await response.json();

  assert.equal(
    body.success,
    expected < 400
  );

  assertPublicData(body);

  return body.data;
}

export async function login(
  email,
  password,
  expected = 200
) {

  return api(
    "/auth/login",
    "POST",
    expected,
    undefined,
    { email, password }
  );
}

export async function verifyPassword(id, password) {

  const row = await prisma.user.findUniqueOrThrow({
    where: { id }
  });

  assert.ok(row.password !== password);

  assert.equal(
    bcrypt.getRounds(row.password),
    12
  );

  assert.equal(
    await bcrypt.compare(password, row.password),
    true
  );

  return row;
}

export async function verifyAudit(
  entityId,
  action,
  outcome = "SUCCESS"
) {

  const count = await prisma.auditLog.count({
    where: {
      entityId,
      action,
      outcome
    }
  });

  assert.ok(count >= 1);
}