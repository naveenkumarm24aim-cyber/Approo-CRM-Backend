import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";

// Isolated unit-test configuration.
// Never connect to the application database.

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.DATABASE_URL =
  "postgresql://unit_test:unit_test@127.0.0.1:1/approo_unit_test";
process.env.CORS_ALLOWED_ORIGINS = "";

const auth = await import("../../src/validators/auth.validator.ts");
const user = await import("../../src/validators/user.validator.ts");
const department = await import("../../src/validators/department.validator.ts");
const request = await import("../../src/validators/request.validator.ts");
const requestType = await import("../../src/validators/requestType.validator.ts");
const workflow = await import("../../src/validators/workflow.validator.ts");
const approval = await import("../../src/validators/approval.validator.ts");
const notification = await import("../../src/validators/notification.validator.ts");
const analytics = await import("../../src/validators/analytics.validator.ts");
const audit = await import("../../src/validators/audit.validator.ts");

const { sanitizeDetails } =
  await import("../../src/services/audit.service.ts");

const id = randomUUID();

const account = {
  name: "Unit Test User",
  email: "unit@example.com",
  password: "SyntheticPassword123"
};

const requestInput = {
  title: "Purchase Request",
  description: "Temporary unit test description.",
  requestTypeId: id
};

const validSteps = [
  { stepOrder: 1, approverRole: "MANAGER" },
  { stepOrder: 2, approverRole: "ADMIN" }
];

const workflowInput = {
  name: "Test Workflow",
  description: "Synthetic workflow",
  requestTypeId: id,
  steps: validSteps
};

function reject(schema, value) {
  assert.equal(
    schema.safeParse(value).success,
    false
  );
}

function accept(schema, value) {
  const result = schema.safeParse(value);

  assert.equal(result.success, true);

  return result.data;
}

// ========================================
// PAGINATION TESTS - 32
// ========================================

const querySchemas = {
  Approval: approval.approvalQuerySchema,
  Department: department.departmentQuerySchema,
  Notification: notification.notificationQuerySchema,
  Request: request.requestQuerySchema,
  RequestType: requestType.requestTypeQuerySchema,
  User: user.userQuerySchema,
  Workflow: workflow.workflowQuerySchema,
  Audit: audit.auditLogQuerySchema
};

for (const [name, schema] of Object.entries(querySchemas)) {

  test(`Pagination ${name} - defaults`, () => {

    const result = accept(schema, {});

    assert.equal(result.page, 1);
    assert.equal(result.limit, 10);
  });

  test(`Pagination ${name} - valid boundaries`, () => {

    const result = accept(schema, {
      page: "1000000",
      limit: "100"
    });

    assert.equal(result.page, 1000000);
    assert.equal(result.limit, 100);
  });

  test(`Pagination ${name} - invalid page rejected`, () => {

    for (const value of [
      "0", "-1", "1.5", "1e2", "0x10",
      "1000001", "01", " 1 ", "",
      null, true, 10, ["1"]
    ]) {

      reject(schema, { page: value });
    }
  });

  test(`Pagination ${name} - invalid limit rejected`, () => {

    for (const value of [
      "0", "-1", "101", "1.5",
      "1e2", "0x10", "01", "",
      null, true, 10, ["1"]
    ]) {

      reject(schema, { limit: value });
    }

    reject(schema, { unexpectedField: "test" });
  });
}

// ========================================
// AUTHENTICATION VALIDATORS - 6
// ========================================

test("VT01 - Registration normalization", () => {

  const result = accept(auth.registerSchema, {
    ...account,
    name: "  Unit Test User  ",
    email: "  UNIT@EXAMPLE.COM  "
  });

  assert.equal(result.name, "Unit Test User");
  assert.equal(result.email, "unit@example.com");
});

test("VT02 - Invalid email addresses rejected", () => {

  for (const email of [
    "",
    "invalid-email",
    "test@",
    "@example.com",
    "a".repeat(65) + "@example.com"
  ]) {

    reject(auth.registerSchema, {
      ...account,
      email
    });
  }
});

test("VT03 - Registration password constraints", () => {

  for (const password of [
    "",
    "a".repeat(11),
    "a".repeat(73),
    "\u00E9".repeat(37)
  ]) {

    reject(auth.registerSchema, {
      ...account,
      password
    });
  }

  accept(auth.registerSchema, {
    ...account,
    password: "a".repeat(72)
  });
});

test("VT04 - Registration protected fields rejected", () => {

  for (const extra of [
    { role: "ADMIN" },
    { isActive: true },
    { tokenVersion: 99 },
    { departmentId: id },
    { id }
  ]) {

    reject(auth.registerSchema, {
      ...account,
      ...extra
    });
  }
});

test("VT05 - Login validation", () => {

  const result = accept(auth.loginSchema, {
    email: "UNIT@EXAMPLE.COM",
    password: account.password
  });

  assert.equal(result.email, account.email);

  reject(auth.loginSchema, {
    email: account.email,
    password: ""
  });

  reject(auth.loginSchema, {
    email: account.email,
    password: account.password,
    role: "ADMIN"
  });
});

test("VT06 - Password change validation", () => {

  accept(auth.changePasswordSchema, {
    currentPassword: account.password,
    newPassword: "AnotherSyntheticPassword123"
  });

  reject(auth.changePasswordSchema, {
    currentPassword: account.password,
    newPassword: account.password
  });

  reject(auth.changePasswordSchema, {
    currentPassword: account.password,
    newPassword: "short"
  });
});

// ========================================
// USER MANAGEMENT - 2
// ========================================

test("VT07 - User creation and default role", () => {

  const result = accept(user.createUserSchema, account);

  assert.equal(result.role, "EMPLOYEE");

  reject(user.createUserSchema, {
    ...account,
    role: "SUPERADMIN"
  });

  reject(user.createUserSchema, {
    ...account,
    tokenVersion: 999
  });
});

test("VT08 - Protected user update fields", () => {

  accept(user.updateUserSchema, {
    name: "Updated User"
  });

  reject(user.updateUserSchema, {});

  for (const field of [
    { role: "ADMIN" },
    { password: account.password },
    { isActive: true },
    { tokenVersion: 99 },
    { departmentId: id }
  ]) {

    reject(user.updateUserSchema, {
      name: "Updated User",
      ...field
    });
  }

  accept(user.assignDepartmentSchema, {
    departmentId: null
  });

  reject(user.updateStatusSchema, {
    isActive: "true"
  });

  reject(user.updateRoleSchema, {
    role: "ADMIN",
    tokenVersion: 999
  });
});

// ========================================
// DEPARTMENTS AND REQUEST TYPES - 2
// ========================================

test("VT09 - Department validation", () => {

  assert.equal(
    accept(department.createDepartmentSchema, {
      name: "  Engineering  "
    }).name,
    "Engineering"
  );

  reject(department.createDepartmentSchema, {
    name: ""
  });

  reject(department.createDepartmentSchema, {
    name: "x".repeat(101)
  });

  reject(department.updateDepartmentSchema, {
    name: "Engineering",
    id
  });
});

test("VT10 - Request type validation", () => {

  accept(requestType.createRequestTypeSchema, {
    name: "Purchase"
  });

  accept(requestType.updateRequestTypeSchema, {
    description: null
  });

  reject(requestType.updateRequestTypeSchema, {});

  reject(requestType.createRequestTypeSchema, {
    name: "Purchase",
    description: "x".repeat(1001)
  });
});

// ========================================
// REQUEST VALIDATORS - 2
// ========================================

test("VT11 - Request creation constraints", () => {

  accept(request.createRequestSchema, requestInput);

  for (const extra of [
    { title: "x" },
    { description: "short" },
    { requestTypeId: "invalid-id" },
    { status: "APPROVED" },
    { userId: id },
    { currentStep: 10 }
  ]) {

    reject(request.createRequestSchema, {
      ...requestInput,
      ...extra
    });
  }
});

test("VT12 - Request update restrictions", () => {

  accept(request.updateRequestSchema, {
    title: "Updated Request"
  });

  reject(request.updateRequestSchema, {});

  reject(request.updateRequestSchema, {
    title: "Updated Request",
    status: "APPROVED"
  });

  reject(request.updateRequestSchema, {
    requestTypeId: id
  });
});

// ========================================
// WORKFLOW VALIDATORS - 4
// ========================================

test("VT13 - Valid workflow steps", () => {

  accept(workflow.createWorkflowSchema, workflowInput);

  accept(workflow.workflowStepsSchema,
    Array.from({ length: 10 }, (_, index) => ({
      stepOrder: index + 1,
      approverRole: "MANAGER"
    }))
  );
});

test("VT14 - Invalid step sequences rejected", () => {

  for (const steps of [
    [],
    [{ stepOrder: 2, approverRole: "MANAGER" }],
    [
      { stepOrder: 1, approverRole: "MANAGER" },
      { stepOrder: 1, approverRole: "ADMIN" }
    ],
    [
      { stepOrder: 1, approverRole: "MANAGER" },
      { stepOrder: 3, approverRole: "ADMIN" }
    ]
  ]) {

    reject(workflow.workflowStepsSchema, steps);
  }

  reject(workflow.workflowStepsSchema,
    Array.from({ length: 11 }, (_, index) => ({
      stepOrder: index + 1,
      approverRole: "MANAGER"
    }))
  );
});

test("VT15 - Invalid approver roles and nested fields", () => {

  reject(workflow.workflowStepsSchema, [
    { stepOrder: 1, approverRole: "EMPLOYEE" }
  ]);

  reject(workflow.workflowStepsSchema, [
    {
      stepOrder: 1,
      approverRole: "MANAGER",
      approverId: id
    }
  ]);

  reject(workflow.updateWorkflowSchema, {
    name: "New Workflow",
    isActive: true
  });
});

test("VT16 - Workflow status and query validation", () => {

  accept(workflow.updateWorkflowStatusSchema, {
    isActive: true
  });

  reject(workflow.updateWorkflowStatusSchema, {
    isActive: "true"
  });

  assert.equal(
    accept(workflow.workflowQuerySchema, {
      isActive: "false"
    }).isActive,
    false
  );

  reject(workflow.workflowQuerySchema, {
    isActive: "yes"
  });
});

// ========================================
// APPROVAL VALIDATORS - 2
// ========================================

test("VT17 - Approval comment and field restrictions", () => {

  accept(approval.approveRequestSchema, {});

  assert.equal(
    accept(approval.approveRequestSchema, {
      comment: "  Approved  "
    }).comment,
    "Approved"
  );

  reject(approval.approveRequestSchema, {
    comment: " "
  });

  reject(approval.approveRequestSchema, {
    approverId: id
  });
});

test("VT18 - Rejection comment requirements", () => {

  accept(approval.rejectRequestSchema, {
    comment: "Insufficient information"
  });

  reject(approval.rejectRequestSchema, {});
  reject(approval.rejectRequestSchema, {
    comment: "No"
  });

  reject(approval.rejectRequestSchema, {
    comment: "Insufficient information",
    status: "REJECTED"
  });
});

// ========================================
// NOTIFICATION VALIDATOR - 1
// ========================================

test("VT19 - Notification filter validation", () => {

  const result = accept(
    notification.notificationQuerySchema,
    {
      isRead: "false",
      type: "REQUEST_APPROVED",
      requestId: id
    }
  );

  assert.equal(result.isRead, false);
  assert.equal(result.requestId, id);

  reject(notification.notificationQuerySchema, {
    isRead: "yes"
  });

  reject(notification.notificationQuerySchema, {
    type: "UNKNOWN"
  });

  reject(notification.notificationQuerySchema, {
    userId: id
  });
});

// ========================================
// ANALYTICS AND AUDIT QUERIES - 2
// ========================================

test("VT20 - Analytics date-range validation", () => {

  const from = "2026-01-01T00:00:00Z";
  const to = "2026-01-31T23:59:59Z";

  const result = accept(
    analytics.analyticsQuerySchema,
    { from, to }
  );

  assert.ok(result.from instanceof Date);
  assert.ok(result.to instanceof Date);

  reject(analytics.analyticsQuerySchema, {
    from: to,
    to: from
  });

  reject(analytics.analyticsQuerySchema, {
    from: "invalid-date"
  });
});

test("VT21 - Audit query filtering restrictions", () => {

  accept(audit.auditLogQuerySchema, {
    action: "LOGIN_SUCCESS",
    entity: "AUTH",
    outcome: "SUCCESS",
    actorRole: "ADMIN",
    userId: id
  });

  reject(audit.auditLogQuerySchema, {
    action: "UNKNOWN_ACTION"
  });

  reject(audit.auditLogQuerySchema, {
    outcome: "UNKNOWN"
  });

  reject(audit.auditLogQuerySchema, {
    from: "2026-02-01T00:00:00Z",
    to: "2026-01-01T00:00:00Z"
  });
});

// ========================================
// AUDIT DATA SANITIZATION - 2
// ========================================

test("VT22 - Safe audit metadata accepted", () => {

  const details = {
    requestId: id,
    previousDepartmentId: null,
    previousRole: "EMPLOYEE",
    newRole: "MANAGER",
    status: "APPROVED",
    currentStep: 2,
    isActive: true
  };

  assert.deepEqual(
    sanitizeDetails(details),
    details
  );

  assert.equal(
    sanitizeDetails(undefined),
    undefined
  );
});

test("VT23 - Unsafe audit metadata rejected", () => {

  for (const details of [
    { password: "SyntheticPassword" },
    { token: "SyntheticToken" },
    { databaseUrl: "SyntheticConnection" },
    { requestId: "invalid-id" },
    { newRole: "SUPERADMIN" },
    { status: "UNKNOWN" },
    { currentStep: -1 },
    { currentStep: 1.5 },
    { isActive: "true" },
    { targetUserId: { nested: id } }
  ]) {

    assert.throws(() =>
      sanitizeDetails(details)
    );
  }
});