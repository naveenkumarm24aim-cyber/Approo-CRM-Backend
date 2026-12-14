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
  api
} from "../helpers/integration.mjs";

const workflowService =
  await import("../../src/services/workflow.service.ts");

const userService =
  await import("../../src/services/user.service.ts");

const workflowController =
  await import("../../src/controllers/workflow.controller.ts");

const userController =
  await import("../../src/controllers/user.controller.ts");

let admin;
let employee;
let department;
let requestType;

const validSteps = [
  { stepOrder: 1, approverRole: "MANAGER" },
  { stepOrder: 2, approverRole: "ADMIN" }
];

function uniqueName(prefix) {
  return `${prefix} ${randomUUID()}`;
}

async function createWorkflow() {
  return api("/workflows", "POST", 201, admin.token, {
    name: uniqueName("Edge Workflow"),
    requestTypeId: requestType.id,
    steps: validSteps
  });
}

function expectedError(statusCode, message) {
  return error => {
    assert.equal(error.statusCode, statusCode);
    assert.match(error.message, message);
    return true;
  };
}

async function controllerResponse(handler, req) {
  let status;
  let body;

  const res = {
    status(value) {
      status = value;
      return this;
    },
    json(value) {
      body = value;
      return this;
    }
  };

  await handler(req, res);

  return { status, body };
}

function adminRequest(overrides = {}) {
  return {
    user: { id: admin.id, role: "ADMIN" },
    body: {},
    query: {},
    params: {},
    ...overrides
  };
}

before(async () => {
  await startTestApp();

  admin = await seedUser("ADMIN");

  department = await prisma.department.create({
    data: {
      name: uniqueName("Edge Department")
    }
  });

  employee = await seedUser(
    "EMPLOYEE",
    department.id
  );

  requestType = await api(
    "/request-types",
    "POST",
    201,
    admin.token,
    {
      name: uniqueName("Edge Request Type"),
      description: "Synthetic coverage fixture"
    }
  );
});

after(async () => {
  await stopTestApp();
});

// ========================================
// WORKFLOW BUSINESS RULES
// ========================================

test("EDGE01 - Unknown workflow and request type rejected", async () => {
  const missing = randomUUID();

  await api(
    `/workflows/${missing}`,
    "GET", 404, admin.token
  );

  await api(
    `/workflows/${missing}`,
    "PATCH", 404, admin.token,
    { name: "Missing Workflow" }
  );

  await api(
    `/workflows/${missing}/status`,
    "PATCH", 404, admin.token,
    { isActive: true }
  );

  const before = await prisma.workflow.count();

  await api(
    "/workflows", "POST", 404, admin.token,
    {
      name: uniqueName("Missing Type Workflow"),
      requestTypeId: randomUUID(),
      steps: validSteps
    }
  );

  assert.equal(
    await prisma.workflow.count(),
    before
  );
});

test("EDGE02 - Active workflow steps cannot be modified", async () => {
  const workflow = await createWorkflow();

  await api(
    `/workflows/${workflow.id}/status`,
    "PATCH", 200, admin.token,
    { isActive: true }
  );

  const before = await prisma.workflow.findUniqueOrThrow({
    where: { id: workflow.id },
    include: { steps: true }
  });

  const audits = await prisma.auditLog.count();

  await api(
    `/workflows/${workflow.id}`,
    "PATCH", 409, admin.token,
    {
      steps: [
        { stepOrder: 1, approverRole: "ADMIN" }
      ]
    }
  );

  const after = await prisma.workflow.findUniqueOrThrow({
    where: { id: workflow.id },
    include: { steps: true }
  });

  assert.deepEqual(after, before);

  assert.equal(
    await prisma.auditLog.count(),
    audits
  );

  await api(
    `/workflows/${workflow.id}/status`,
    "PATCH", 200, admin.token,
    { isActive: false }
  );
});

test("EDGE03 - Only one active workflow per request type", async () => {
  const first = await createWorkflow();
  const second = await createWorkflow();

  await api(
    `/workflows/${first.id}/status`,
    "PATCH", 200, admin.token,
    { isActive: true }
  );

  await api(
    `/workflows/${second.id}/status`,
    "PATCH", 409, admin.token,
    { isActive: true }
  );

  const active = await prisma.workflow.findMany({
    where: {
      requestTypeId: requestType.id,
      isActive: true
    }
  });

  assert.equal(active.length, 1);
  assert.equal(active[0].id, first.id);

  await api(
    `/workflows/${first.id}/status`,
    "PATCH", 200, admin.token,
    { isActive: false }
  );
});

test("EDGE04 - Workflow filtering and nullable description", async () => {
  const workflow = await createWorkflow();

  const updated = await api(
    `/workflows/${workflow.id}`,
    "PATCH", 200, admin.token,
    { description: "Unique coverage description" }
  );

  assert.equal(
    updated.description,
    "Unique coverage description"
  );

  const query = new URLSearchParams({
    requestTypeId: requestType.id,
    isActive: "false",
    search: workflow.name,
    page: "1",
    limit: "10"
  });

  const result = await api(
    `/workflows?${query}`,
    "GET", 200, admin.token
  );

  assert.equal(result.pagination.total, 1);
  assert.equal(result.workflows[0].id, workflow.id);

  const cleared = await api(
    `/workflows/${workflow.id}`,
    "PATCH", 200, admin.token,
    { description: null }
  );

  assert.equal(cleared.description, null);
});

test("EDGE05 - Service-level invalid workflow steps rejected", async () => {
  const before = await prisma.workflow.count();

  const invalidSteps = [
    [],
    Array.from({ length: 11 }, (_, index) => ({
      stepOrder: index + 1,
      approverRole: "ADMIN"
    })),
    [{ stepOrder: 2, approverRole: "ADMIN" }],
    [{ stepOrder: 1, approverRole: "EMPLOYEE" }]
  ];

  for (const steps of invalidSteps) {
    await assert.rejects(
      workflowService.createWorkflow({
        name: uniqueName("Invalid Service Workflow"),
        requestTypeId: requestType.id,
        steps
      }, admin.id),
      expectedError(400, /Workflow|Approval steps/)
    );
  }

  assert.equal(
    await prisma.workflow.count(),
    before
  );
});

test("EDGE06 - Workflow service independently verifies administrator", async () => {
  const workflow = await createWorkflow();

  const before = await prisma.workflow.findUniqueOrThrow({
    where: { id: workflow.id }
  });

  await assert.rejects(
    workflowService.updateWorkflow(
      workflow.id,
      { name: "Unauthorized modification" },
      randomUUID()
    ),
    expectedError(401, /Unauthorized/)
  );

  await assert.rejects(
    workflowService.updateWorkflow(
      workflow.id,
      { name: "Unauthorized modification" },
      employee.id
    ),
    expectedError(403, /Access denied/)
  );

  assert.deepEqual(
    await prisma.workflow.findUniqueOrThrow({
      where: { id: workflow.id }
    }),
    before
  );
});

// ========================================
// USER MANAGEMENT BUSINESS RULES
// ========================================

test("EDGE07 - Duplicate email creation and update rejected", async () => {
  const other = await seedUser();

  const before = await prisma.user.count();

  await api(
    "/users", "POST", 409, admin.token,
    {
      name: "Duplicate Synthetic User",
      email: employee.email,
      password: fixturePassword()
    }
  );

  await api(
    `/users/${other.id}`,
    "PATCH", 409, admin.token,
    { email: employee.email }
  );

  assert.equal(await prisma.user.count(), before);

  const unchanged = await prisma.user.findUniqueOrThrow({
    where: { id: other.id }
  });

  assert.equal(unchanged.email, other.email);
});

test("EDGE08 - Unknown user operations return 404", async () => {
  const missing = randomUUID();

  await api(
    `/users/${missing}`,
    "GET", 404, admin.token
  );

  for (const [suffix, payload] of [
    ["", { name: "Missing User" }],
    ["/role", { role: "MANAGER" }],
    ["/status", { isActive: false }],
    ["/department", { departmentId: department.id }]
  ]) {
    await api(
      `/users/${missing}${suffix}`,
      "PATCH", 404, admin.token,
      payload
    );
  }
});

test("EDGE09 - Department existence validated on creation and assignment", async () => {
  const missingDepartment = randomUUID();

  const before = await prisma.user.count();

  await api(
    "/users", "POST", 404, admin.token,
    {
      name: "Invalid Department User",
      email: fixtureEmail(),
      password: fixturePassword(),
      departmentId: missingDepartment
    }
  );

  assert.equal(await prisma.user.count(), before);

  await api(
    `/users/${employee.id}/department`,
    "PATCH", 404, admin.token,
    { departmentId: missingDepartment }
  );

  const stored = await prisma.user.findUniqueOrThrow({
    where: { id: employee.id }
  });

  assert.equal(stored.departmentId, department.id);

  const created = await api(
    "/users", "POST", 201, admin.token,
    {
      name: "Valid Department User",
      email: fixtureEmail(),
      password: fixturePassword(),
      departmentId: department.id
    }
  );

  assert.equal(created.departmentId, department.id);
});

test("EDGE10 - Administrator cannot change own role or deactivate self", async () => {
  const before = await prisma.user.findUniqueOrThrow({
    where: { id: admin.id }
  });

  await api(
    `/users/${admin.id}/role`,
    "PATCH", 400, admin.token,
    { role: "EMPLOYEE" }
  );

  await api(
    `/users/${admin.id}/status`,
    "PATCH", 400, admin.token,
    { isActive: false }
  );

  const after = await prisma.user.findUniqueOrThrow({
    where: { id: admin.id }
  });

  assert.deepEqual(after, before);
});

test("EDGE11 - User filtering and email-only update", async () => {
  const user = await seedUser(
    "EMPLOYEE",
    department.id
  );

  const email = fixtureEmail();

  const updated = await api(
    `/users/${user.id}`,
    "PATCH", 200, admin.token,
    { email }
  );

  assert.equal(updated.email, email);

  const query = new URLSearchParams({
    role: "EMPLOYEE",
    departmentId: department.id,
    isActive: "true",
    search: email,
    page: "1",
    limit: "10"
  });

  const result = await api(
    `/users?${query}`,
    "GET", 200, admin.token
  );

  assert.equal(result.pagination.total, 1);
  assert.equal(result.users[0].id, user.id);
  assert.equal(result.users[0].email, email);

  assert.equal(
    Object.hasOwn(result.users[0], "password"),
    false
  );
});

test("EDGE12 - User service independently verifies administrator", async () => {
  const before = await prisma.user.findUniqueOrThrow({
    where: { id: employee.id }
  });

  for (const [actorId, status, message] of [
    [randomUUID(), 401, /Unauthorized/],
    [employee.id, 403, /Access denied/]
  ]) {
    await assert.rejects(
      userService.updateUser(
        employee.id,
        { name: "Unauthorized update" },
        actorId
      ),
      expectedError(status, message)
    );
  }

  assert.deepEqual(
    await prisma.user.findUniqueOrThrow({
      where: { id: employee.id }
    }),
    before
  );
});

// ========================================
// DIRECT CONTROLLER PROTECTION
// ========================================

test("EDGE13 - Controllers independently enforce authentication and role", async () => {
  const handlers = [
    ...Object.values(workflowController),
    ...Object.values(userController)
  ].filter(value => typeof value === "function");

  assert.equal(handlers.length, 12);

  for (const handler of handlers) {
    for (const [user, expected] of [
      [undefined, 401],
      [{ id: employee.id, role: "EMPLOYEE" }, 403]
    ]) {
      const result = await controllerResponse(
        handler,
        adminRequest({ user })
      );

      assert.equal(result.status, expected);
      assert.equal(result.body.success, false);
    }
  }
});

test("EDGE14 - Controller input validation blocks invalid operations", async () => {
  const validId = randomUUID();

  const cases = [
    [workflowController.createWorkflow, { body: {} }],
    [workflowController.getWorkflows, { query: { page: "0" } }],
    [workflowController.getWorkflowById, { params: { id: "invalid" } }],
    [workflowController.updateWorkflow, { params: { id: "invalid" } }],
    [workflowController.updateWorkflow, { params: { id: validId }, body: {} }],
    [workflowController.updateWorkflowStatus, { params: { id: "invalid" } }],
    [workflowController.updateWorkflowStatus, {
      params: { id: validId },
      body: { isActive: "true" }
    }],
    [userController.createUser, { body: {} }],
    [userController.getUsers, { query: { page: "0" } }],
    [userController.getUserById, { params: { id: "invalid" } }],
    [userController.updateUser, { params: { id: validId }, body: {} }],
    [userController.updateUserRole, {
      params: { id: validId },
      body: { role: "SUPERADMIN" }
    }],
    [userController.updateUserStatus, {
      params: { id: validId },
      body: { isActive: "false" }
    }],
    [userController.assignDepartment, {
      params: { id: validId },
      body: { departmentId: "invalid" }
    }]
  ];

  const before = await Promise.all([
    prisma.user.count(),
    prisma.workflow.count(),
    prisma.workflowStep.count(),
    prisma.auditLog.count()
  ]);

  for (const [handler, overrides] of cases) {
    const result = await controllerResponse(
      handler,
      adminRequest(overrides)
    );

    assert.equal(result.status, 400);
    assert.equal(result.body.success, false);
  }

  assert.deepEqual(
    await Promise.all([
      prisma.user.count(),
      prisma.workflow.count(),
      prisma.workflowStep.count(),
      prisma.auditLog.count()
    ]),
    before
  );
});