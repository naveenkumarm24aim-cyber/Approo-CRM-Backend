import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  prisma,
  startTestApp,
  stopTestApp,
  seedUser,
  api
} from "../helpers/integration.mjs";

const departmentService =
  await import("../../src/services/department.service.ts");

const requestTypeService =
  await import("../../src/services/requestType.service.ts");

const departmentController =
  await import("../../src/controllers/department.controller.ts");

const requestTypeController =
  await import("../../src/controllers/requestType.controller.ts");

let admin;
let employee;
let inactiveAdmin;

function uniqueName(prefix) {
  return `${prefix} ${randomUUID()}`;
}

function expectedError(status, message) {
  return error => {
    assert.equal(error.statusCode, status);
    assert.match(error.message, message);
    return true;
  };
}

async function respond(handler, overrides = {}) {
  let status;
  let body;

  const req = {
    user: { id: admin.id, role: "ADMIN" },
    params: {},
    query: {},
    body: {},
    ...overrides
  };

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

async function createDepartment() {
  return api(
    "/departments", "POST", 201, admin.token,
    { name: uniqueName("Coverage Department") }
  );
}

async function createRequestType() {
  return api(
    "/request-types", "POST", 201, admin.token,
    { name: uniqueName("Coverage Request Type") }
  );
}

async function counts() {
  return Promise.all([
    prisma.department.count(),
    prisma.requestType.count(),
    prisma.user.count(),
    prisma.auditLog.count()
  ]);
}

before(async () => {
  await startTestApp();

  admin = await seedUser("ADMIN");
  employee = await seedUser("EMPLOYEE");
  inactiveAdmin = await seedUser("ADMIN");

  await prisma.user.update({
    where: { id: inactiveAdmin.id },
    data: { isActive: false }
  });
});

after(async () => {
  await stopTestApp();
});

// ========================================
// DEPARTMENT BUSINESS RULES
// ========================================

test("CFG01 - Duplicate department creation rejected", async () => {
  const department = await createDepartment();

  const before = await counts();

  await api(
    "/departments", "POST", 409, admin.token,
    { name: department.name }
  );

  assert.deepEqual(await counts(), before);
});

test("CFG02 - Duplicate department update preserves original record", async () => {
  const first = await createDepartment();
  const second = await createDepartment();

  const before = await counts();

  await api(
    `/departments/${second.id}`,
    "PATCH", 409, admin.token,
    { name: first.name }
  );

  const stored = await prisma.department.findUniqueOrThrow({
    where: { id: second.id }
  });

  assert.equal(stored.name, second.name);
  assert.deepEqual(await counts(), before);
});

test("CFG03 - Unknown department operations return 404", async () => {
  const missing = randomUUID();

  const before = await counts();

  await api(
    `/departments/${missing}`,
    "GET", 404, admin.token
  );

  await api(
    `/departments/${missing}`,
    "PATCH", 404, admin.token,
    { name: "Unknown department" }
  );

  await api(
    `/departments/${missing}`,
    "DELETE", 404, admin.token
  );

  assert.deepEqual(await counts(), before);
});

test("CFG04 - Department with assigned users cannot be deleted", async () => {
  const department = await createDepartment();

  const assigned = await seedUser(
    "EMPLOYEE",
    department.id
  );

  const before = await counts();

  await api(
    `/departments/${department.id}`,
    "DELETE", 409, admin.token
  );

  const stored = await prisma.user.findUniqueOrThrow({
    where: { id: assigned.id }
  });

  assert.equal(stored.departmentId, department.id);

  assert.equal(
    await prisma.department.count({
      where: { id: department.id }
    }),
    1
  );

  assert.deepEqual(await counts(), before);
});

test("CFG05 - Department search and pagination", async () => {
  const department = await createDepartment();

  const query = new URLSearchParams({
    search: department.name.toLowerCase(),
    page: "1",
    limit: "10"
  });

  const result = await api(
    `/departments?${query}`,
    "GET", 200, admin.token
  );

  assert.equal(result.pagination.total, 1);
  assert.equal(result.pagination.page, 1);
  assert.equal(result.departments.length, 1);
  assert.equal(result.departments[0].id, department.id);

  const empty = await api(
    `/departments?search=${randomUUID()}`,
    "GET", 200, admin.token
  );

  assert.equal(empty.pagination.total, 0);
  assert.equal(empty.pagination.totalPages, 0);
  assert.deepEqual(empty.departments, []);
});

test("CFG06 - Department service independently checks actor privileges", async () => {
  const before = await counts();

  const actors = [
    [randomUUID(), 401, /Unauthorized/],
    [inactiveAdmin.id, 401, /Unauthorized/],
    [employee.id, 403, /Access denied/]
  ];

  for (const [actor, status, message] of actors) {
    await assert.rejects(
      departmentService.createDepartment(
        { name: uniqueName("Blocked Department") },
        actor
      ),
      expectedError(status, message)
    );
  }

  assert.deepEqual(await counts(), before);
});

// ========================================
// REQUEST TYPE BUSINESS RULES
// ========================================

test("CFG07 - Duplicate request type creation rejected", async () => {
  const type = await createRequestType();

  const before = await counts();

  await api(
    "/request-types", "POST", 409, admin.token,
    { name: type.name }
  );

  assert.deepEqual(await counts(), before);
});

test("CFG08 - Duplicate request type update rejected", async () => {
  const first = await createRequestType();
  const second = await createRequestType();

  const before = await counts();

  await api(
    `/request-types/${second.id}`,
    "PATCH", 409, admin.token,
    { name: first.name }
  );

  const stored = await prisma.requestType.findUniqueOrThrow({
    where: { id: second.id }
  });

  assert.equal(stored.name, second.name);
  assert.deepEqual(await counts(), before);
});

test("CFG09 - Unknown request type operations return 404", async () => {
  const missing = randomUUID();

  const before = await counts();

  await api(
    `/request-types/${missing}`,
    "GET", 404, admin.token
  );

  await api(
    `/request-types/${missing}`,
    "PATCH", 404, admin.token,
    { name: "Unknown Request Type" }
  );

  assert.deepEqual(await counts(), before);
});

test("CFG10 - Request type optional description and search", async () => {
  const type = await createRequestType();

  assert.equal(type.description, null);

  const description = uniqueName("Searchable Description");

  const updated = await api(
    `/request-types/${type.id}`,
    "PATCH", 200, admin.token,
    { description }
  );

  assert.equal(updated.description, description);
  assert.equal(updated.name, type.name);

  const query = new URLSearchParams({
    search: description.toLowerCase(),
    page: "1",
    limit: "10"
  });

  const result = await api(
    `/request-types?${query}`,
    "GET", 200, employee.token
  );

  assert.equal(result.pagination.total, 1);
  assert.equal(result.requestTypes[0].id, type.id);

  const detail = await api(
    `/request-types/${type.id}`,
    "GET", 200, employee.token
  );

  assert.equal(detail.id, type.id);

  const cleared = await api(
    `/request-types/${type.id}`,
    "PATCH", 200, admin.token,
    { description: null }
  );

  assert.equal(cleared.description, null);
});

test("CFG11 - Request type service checks active administrator", async () => {
  const before = await counts();

  for (const [actor, status, message] of [
    [randomUUID(), 401, /Unauthorized/],
    [inactiveAdmin.id, 401, /Unauthorized/],
    [employee.id, 403, /Access denied/]
  ]) {
    await assert.rejects(
      requestTypeService.createRequestType(
        { name: uniqueName("Blocked Request Type") },
        actor
      ),
      expectedError(status, message)
    );
  }

  assert.deepEqual(await counts(), before);
});

// ========================================
// DIRECT CONTROLLER VERIFICATION
// ========================================

test("CFG12 - Department controllers enforce administrator access", async () => {
  const handlers = [
    departmentController.createDepartment,
    departmentController.getDepartments,
    departmentController.getDepartmentById,
    departmentController.updateDepartment,
    departmentController.deleteDepartment
  ];

  const before = await counts();

  for (const handler of handlers) {
    for (const [user, expected] of [
      [undefined, 401],
      [{ id: employee.id, role: "EMPLOYEE" }, 403]
    ]) {
      const result = await respond(handler, { user });

      assert.equal(result.status, expected);
      assert.equal(result.body.success, false);
    }
  }

  assert.deepEqual(await counts(), before);
});

test("CFG13 - Request type controller authorization boundaries", async () => {
  const handlers = [
    requestTypeController.createRequestType,
    requestTypeController.getRequestTypes,
    requestTypeController.getRequestTypeById,
    requestTypeController.updateRequestType
  ];

  for (const handler of handlers) {
    const result = await respond(handler, {
      user: undefined
    });

    assert.equal(result.status, 401);
    assert.equal(result.body.success, false);
  }

  for (const handler of [
    requestTypeController.createRequestType,
    requestTypeController.updateRequestType
  ]) {
    const result = await respond(handler, {
      user: {
        id: employee.id,
        role: "EMPLOYEE"
      }
    });

    assert.equal(result.status, 403);
    assert.equal(result.body.success, false);
  }
});

test("CFG14 - Department and request type validation failures", async () => {
  const id = randomUUID();

  const cases = [
    [departmentController.createDepartment, {
      body: { name: "x" }
    }],
    [departmentController.getDepartments, {
      query: { limit: "0" }
    }],
    [departmentController.getDepartmentById, {
      params: { id: "invalid" }
    }],
    [departmentController.updateDepartment, {
      params: { id },
      body: {}
    }],
    [departmentController.deleteDepartment, {
      params: { id: "invalid" }
    }],
    [requestTypeController.createRequestType, {
      body: {}
    }],
    [requestTypeController.getRequestTypes, {
      query: { page: "0" }
    }],
    [requestTypeController.getRequestTypeById, {
      params: { id: "invalid" }
    }],
    [requestTypeController.updateRequestType, {
      params: { id },
      body: {}
    }]
  ];

  const before = await counts();

  for (const [handler, request] of cases) {
    const result = await respond(handler, request);

    assert.equal(result.status, 400);
    assert.equal(result.body.success, false);
  }

  assert.deepEqual(await counts(), before);
});

// ========================================
// CONTROLLED DATABASE FAILURE SIMULATION
// ========================================

// Mock only the transaction method in this test process.
// No database failure is induced on the actual server.
// Every mock is restored in finally.

async function withTransactionFailure(t, error, callback) {
  const original = prisma.$transaction;

  assert.equal(typeof original, "function");

  let calls = 0;

  const replacement = async () => {
    calls++;
    throw error;
  };

  try {
    prisma.$transaction = replacement;

    assert.equal(
      prisma.$transaction,
      replacement,
      "Transaction replacement must be active"
    );

    await callback();

    assert.equal(
      calls,
      1,
      "Simulated transaction must execute exactly once"
    );
  } finally {
    prisma.$transaction = original;

    assert.equal(
      prisma.$transaction,
      original,
      "Original transaction method must be restored"
    );
  }
}

test("CFG15 - Department Prisma error mapping", async t => {
  const before = await counts();

  for (const [code, status, message] of [
    ["P2002", 409, /Department already exists/],
    ["P2025", 404, /Department not found/],
    ["P2003", 409, /associated records/],
    ["P2034", 409, /Concurrent update/]
  ]) {
    await withTransactionFailure(
      t,
      { code },
      async () => {
        await assert.rejects(
          departmentService.createDepartment(
            { name: uniqueName("Simulated Department") },
            admin.id
          ),
          expectedError(status, message)
        );
      }
    );
  }

  assert.deepEqual(await counts(), before);
});

test("CFG16 - Request type Prisma error mapping", async t => {
  const before = await counts();

  for (const [code, status, message] of [
    ["P2002", 409, /Request type already exists/],
    ["P2025", 404, /Request type not found/],
    ["P2034", 409, /Concurrent update/]
  ]) {
    await withTransactionFailure(
      t,
      { code },
      async () => {
        await assert.rejects(
          requestTypeService.createRequestType(
            { name: uniqueName("Simulated Request Type") },
            admin.id
          ),
          expectedError(status, message)
        );
      }
    );
  }

  assert.deepEqual(await counts(), before);
});

test("CFG17 - Department unexpected errors produce safe HTTP 500", async t => {
  const before = await counts();

  for (const failure of [
    new Error("SYNTHETIC_INTERNAL_DETAIL"),
    null,
    "SYNTHETIC_FAILURE",
    { code: "UNKNOWN_TEST_CODE" }
  ]) {
    await withTransactionFailure(
      t,
      failure,
      async () => {
        const result = await respond(
          departmentController.createDepartment,
          { body: { name: "Synthetic Department" } }
        );

        assert.equal(result.status, 500);

        assert.deepEqual(result.body, {
          success: false,
          message: "Internal server error"
        });
      }
    );
  }

  assert.deepEqual(await counts(), before);
});

test("CFG18 - Request type unexpected errors produce safe HTTP 500", async t => {
  const before = await counts();

  for (const failure of [
    new Error("SYNTHETIC_INTERNAL_DETAIL"),
    null,
    "SYNTHETIC_FAILURE",
    { code: "UNKNOWN_TEST_CODE" }
  ]) {
    await withTransactionFailure(
      t,
      failure,
      async () => {
        const result = await respond(
          requestTypeController.createRequestType,
          { body: { name: "Synthetic Request Type" } }
        );

        assert.equal(result.status, 500);

        assert.deepEqual(result.body, {
          success: false,
          message: "Internal server error"
        });
      }
    );
  }

  assert.deepEqual(await counts(), before);
});