import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  prisma,
  startTestApp,
  stopTestApp,
  seedUser,
  fixtureEmail,
  fixturePassword,
  generateToken,
  verifyPassword,
  verifyAudit,
  api,
  login
} from "../helpers/integration.mjs";

let admin;

before(async () => {

  await startTestApp();

  admin = await seedUser("ADMIN");
});

after(async () => {

  await stopTestApp();
});

test("IT01 - Health and unauthenticated access", async () => {

  await api("/health", "GET", 200);

  await api("/users", "GET", 401);

  await api("/auth/me", "GET", 401);
});

test("IT02 - Registration and secure password storage", async () => {

  const email = fixtureEmail();
  const password = fixturePassword();

  await api(
    "/auth/register", "POST", 201, undefined,
    {
      name: "Integration Employee",
      email: email.toUpperCase(),
      password
    }
  );

  const row = await prisma.user.findUniqueOrThrow({
    where: { email }
  });

  assert.equal(row.role, "EMPLOYEE");
  assert.equal(row.isActive, true);

  await verifyPassword(row.id, password);
});

test("IT03 - Registration privilege injection denied", async () => {

  const email = fixtureEmail();

  await api(
    "/auth/register", "POST", 400, undefined,
    {
      name: "Invalid Registration",
      email,
      password: fixturePassword(),
      role: "ADMIN"
    }
  );

  assert.equal(
    await prisma.user.count({ where: { email } }),
    0
  );
});

test("IT04 - Login, JWT and invalid credential rejection", async () => {

  const employee = await seedUser();

  const result = await login(
    employee.email,
    employee.password
  );

  assert.ok(typeof result.token === "string");

  await api(
    "/auth/me", "GET", 200, result.token
  );

  await login(
    employee.email,
    fixturePassword(),
    401
  );

  await api(
    "/auth/me", "GET", 401, "invalid-token"
  );

  await verifyAudit(employee.id, "LOGIN_SUCCESS");

  await verifyAudit(
    employee.id, "LOGIN_FAILED", "FAILURE"
  );
});

test("IT05 - Administrator creates and reads users", async () => {

  const email = fixtureEmail();
  const password = fixturePassword();

  const created = await api(
    "/users", "POST", 201, admin.token,
    {
      name: "Admin Created Employee",
      email,
      password
    }
  );

  assert.ok(created.id);

  const row = await verifyPassword(
    created.id, password
  );

  assert.equal(row.role, "EMPLOYEE");
  assert.equal(row.email, email);

  await api("/users?limit=10", "GET", 200, admin.token);

  const detail = await api(
    `/users/${created.id}`, "GET", 200, admin.token
  );

  assert.equal(detail.id, created.id);

  await verifyAudit(created.id, "USER_CREATED");
});

test("IT06 - Manager and employee authorization", async () => {

  const manager = await seedUser("MANAGER");
  const employee = await seedUser("EMPLOYEE");

  for (const actor of [manager, employee]) {

    await api("/users", "GET", 403, actor.token);

    const email = fixtureEmail();

    await api(
      "/users", "POST", 403, actor.token,
      {
        name: "Unauthorized Account",
        email,
        password: fixturePassword(),
        role: "ADMIN"
      }
    );

    assert.equal(
      await prisma.user.count({ where: { email } }),
      0
    );

    await api(
      `/users/${actor.id}/role`,
      "PATCH", 403, actor.token,
      { role: "ADMIN" }
    );

    const row = await prisma.user.findUniqueOrThrow({
      where: { id: actor.id }
    });

    assert.equal(row.role, actor.role);
  }
});

test("IT07 - User updates and department assignment", async () => {

  const employee = await seedUser();

  const department = await prisma.department.create({
    data: {
      name: `Department ${randomUUID()}`
    }
  });

  await api(
    `/users/${employee.id}`,
    "PATCH", 200, admin.token,
    { name: "Updated Integration Employee" }
  );

  await api(
    `/users/${employee.id}/department`,
    "PATCH", 200, admin.token,
    { departmentId: department.id }
  );

  let row = await prisma.user.findUniqueOrThrow({
    where: { id: employee.id }
  });

  assert.equal(
    row.name,
    "Updated Integration Employee"
  );

  assert.equal(row.departmentId, department.id);

  await api(
    `/users/${employee.id}/department`,
    "PATCH", 200, admin.token,
    { departmentId: null }
  );

  row = await prisma.user.findUniqueOrThrow({
    where: { id: employee.id }
  });

  assert.equal(row.departmentId, null);

  await verifyAudit(employee.id, "USER_UPDATED");

  await verifyAudit(
    employee.id, "USER_DEPARTMENT_CHANGED"
  );
});

test("IT08 - Password change and old token invalidation", async () => {

  const employee = await seedUser();
  const newPassword = fixturePassword();

  await api(
    "/auth/change-password",
    "PATCH", 400, employee.token,
    {
      currentPassword: employee.password,
      newPassword: "short"
    }
  );

  await api(
    "/auth/change-password",
    "PATCH", 200, employee.token,
    {
      currentPassword: employee.password,
      newPassword
    }
  );

  const row = await verifyPassword(
    employee.id,
    newPassword
  );

  assert.equal(
    row.tokenVersion,
    employee.tokenVersion + 1
  );

  await api(
    "/auth/me", "GET", 401, employee.token
  );

  await login(
    employee.email, employee.password, 401
  );

  const fresh = await login(
    employee.email, newPassword
  );

  await api(
    "/auth/me", "GET", 200, fresh.token
  );

  await verifyAudit(
    employee.id, "PASSWORD_CHANGED"
  );
});

test("IT09 - Role change invalidates existing token", async () => {

  const employee = await seedUser();

  await api(
    `/users/${employee.id}/role`,
    "PATCH", 200, admin.token,
    { role: "MANAGER" }
  );

  await api(
    "/auth/me", "GET", 401, employee.token
  );

  const row = await prisma.user.findUniqueOrThrow({
    where: { id: employee.id }
  });

  assert.equal(row.role, "MANAGER");

  assert.equal(
    row.tokenVersion,
    employee.tokenVersion + 1
  );

  const freshToken = generateToken(
    row.id,
    row.tokenVersion
  );

  await api(
    "/approvals", "GET", 200, freshToken
  );

  await api(
    "/users", "GET", 403, freshToken
  );

  await verifyAudit(
    employee.id, "USER_ROLE_CHANGED"
  );
});

test("IT10 - Account deactivation and reactivation", async () => {

  const employee = await seedUser();

  await api(
    `/users/${employee.id}/status`,
    "PATCH", 200, admin.token,
    { isActive: false }
  );

  await api(
    "/auth/me", "GET", 401, employee.token
  );

  await login(
    employee.email, employee.password, 401
  );

  const disabled = await prisma.user.findUniqueOrThrow({
    where: { id: employee.id }
  });

  assert.equal(disabled.isActive, false);

  await api(
    `/users/${employee.id}/status`,
    "PATCH", 200, admin.token,
    { isActive: true }
  );

  const fresh = await login(
    employee.email, employee.password
  );

  await api(
    "/auth/me", "GET", 200, fresh.token
  );

  await api(
    "/auth/me", "GET", 401, employee.token
  );

  await verifyAudit(
    employee.id, "USER_STATUS_CHANGED"
  );
});

test("IT11 - Department management lifecycle", async () => {

  const department = await api(
    "/departments",
    "POST", 201, admin.token,
    { name: `Test Department ${randomUUID()}` }
  );

  const updatedName = `Updated ${randomUUID()}`;

  await api(
    `/departments/${department.id}`,
    "PATCH", 200, admin.token,
    { name: updatedName }
  );

  const row = await prisma.department.findUniqueOrThrow({
    where: { id: department.id }
  });

  assert.equal(row.name, updatedName);

  await api(
    `/departments/${department.id}`,
    "DELETE", 200, admin.token
  );

  assert.equal(
    await prisma.department.count({
      where: { id: department.id }
    }),
    0
  );

  for (const action of [
    "DEPARTMENT_CREATED",
    "DEPARTMENT_UPDATED",
    "DEPARTMENT_DELETED"
  ]) {

    await verifyAudit(department.id, action);
  }
});

test("IT12 - Authentication audit privacy", async () => {

  const employee = await seedUser();

  const result = await login(
    employee.email,
    employee.password
  );

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: employee.id }
  });

  const logs = await prisma.auditLog.findMany({
    where: { entityId: employee.id }
  });

  assert.ok(
    logs.some(
      log => log.action === "LOGIN_SUCCESS"
    )
  );

  const serialized = JSON.stringify(logs);

  for (const value of [
    employee.password,
    user.password,
    result.token
  ]) {

    assert.ok(
      !serialized.includes(value),
      "Sensitive fixture value exposed"
    );
  }

  await api(
    "/audit-logs", "GET", 200, admin.token
  );

  await api(
    "/audit-logs", "GET", 403, employee.token
  );
});