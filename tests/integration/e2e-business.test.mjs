import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";

import {
  prisma,
  startTestApp,
  stopTestApp,
  seedUser,
  fixtureEmail,
  fixturePassword,
  generateToken,
  verifyAudit,
  api,
  login
} from "../helpers/integration.mjs";

let admin;
let manager;
let employee;
let department;
let requestType;
let workflow;

function uniqueName(prefix) {
  return `${prefix} ${randomUUID()}`;
}

async function createAccount(role, departmentId) {

  const email = fixtureEmail();
  const password = fixturePassword();

  const created = await api(
    "/users",
    "POST",
    201,
    admin.token,
    {
      name: uniqueName(role),
      email,
      password,
      role,
      departmentId
    }
  );

  const session = await login(email, password);

  assert.ok(typeof session.token === "string");

  await api(
    "/auth/me",
    "GET",
    200,
    session.token
  );

  await verifyAudit(
    created.id,
    "USER_CREATED"
  );

  return {
    id: created.id,
    email,
    role,
    token: session.token
  };
}

before(async () => {

  await startTestApp();

  admin = await seedUser("ADMIN");

  const session = await login(
    admin.email,
    admin.password
  );

  admin.token = session.token;

  department = await api(
    "/departments",
    "POST",
    201,
    admin.token,
    {
      name: uniqueName("E2E Department")
    }
  );

  manager = await createAccount(
    "MANAGER",
    department.id
  );

  employee = await createAccount(
    "EMPLOYEE",
    department.id
  );

  requestType = await api(
    "/request-types",
    "POST",
    201,
    admin.token,
    {
      name: uniqueName("Purchase Approval"),
      description: "End-to-end business approval test."
    }
  );

  workflow = await api(
    "/workflows",
    "POST",
    201,
    admin.token,
    {
      name: uniqueName("Three Level Workflow"),
      description: "Manager, administrator and manager approval.",
      requestTypeId: requestType.id,
      steps: [
        { stepOrder: 1, approverRole: "MANAGER" },
        { stepOrder: 2, approverRole: "ADMIN" },
        { stepOrder: 3, approverRole: "MANAGER" }
      ]
    }
  );

  assert.equal(workflow.isActive, false);

  await api(
    `/workflows/${workflow.id}/status`,
    "PATCH",
    200,
    admin.token,
    { isActive: true }
  );

  const stored = await prisma.workflow.findUniqueOrThrow({
    where: { id: workflow.id }
  });

  assert.equal(stored.isActive, true);
});

after(async () => {
  await stopTestApp();
});

async function submit() {

  const request = await api(
    "/requests",
    "POST",
    201,
    employee.token,
    {
      title: uniqueName("Equipment Purchase"),
      description: "Employee requests equipment for business operations.",
      requestTypeId: requestType.id
    }
  );

  assert.equal(request.status, "PENDING");
  assert.equal(request.currentStep, 1);
  assert.equal(request.userId, employee.id);
  assert.equal(request.workflowId, workflow.id);

  return request;
}

async function assignment(
  requestId,
  expectedStep,
  expectedRole
) {

  const rows = await prisma.approval.findMany({
    where: {
      requestId,
      status: "PENDING"
    }
  });

  assert.equal(rows.length, 1);

  const approval = rows[0];

  const step = await prisma.workflowStep.findUniqueOrThrow({
    where: { id: approval.workflowStepId }
  });

  assert.equal(step.stepOrder, expectedStep);
  assert.equal(step.approverRole, expectedRole);

  const actor = await prisma.user.findUniqueOrThrow({
    where: { id: approval.approverId },
    select: {
      id: true,
      role: true,
      isActive: true,
      tokenVersion: true
    }
  });

  assert.equal(actor.role, expectedRole);
  assert.equal(actor.isActive, true);
  assert.notEqual(actor.id, employee.id);

  if (expectedRole === "MANAGER") {
    assert.equal(actor.id, manager.id);
  }

  const token = actor.id === manager.id
    ? manager.token
    : actor.id === admin.id
      ? admin.token
      : generateToken(actor.id, actor.tokenVersion);

  return { approval, actor, token };
}

async function decision(
  item,
  action = "approve"
) {

  return api(
    `/approvals/${item.approval.id}/${action}`,
    "PATCH",
    200,
    item.token,
    {
      comment: "End-to-end workflow decision."
    }
  );
}

async function readRequest(id) {

  return api(
    `/requests/${id}`,
    "GET",
    200,
    employee.token
  );
}

function sameFields(actual, expected) {

  for (const [key, value] of Object.entries(expected)) {
    assert.deepEqual(
      actual[key],
      value,
      `Analytics field: ${key}`
    );
  }
}

function statusMetrics(rows) {

  const approved = rows.filter(
    row => row.status === "APPROVED"
  ).length;

  const rejected = rows.filter(
    row => row.status === "REJECTED"
  ).length;

  const decided = approved + rejected;

  return {
    total: rows.length,

    pending: rows.filter(
      row => row.status === "PENDING"
    ).length,

    approved,
    rejected,

    cancelled: rows.filter(
      row => row.status === "CANCELLED"
    ).length,

    decided,

    approvalRate: decided === 0
      ? null
      : Math.round(approved / decided * 10000) / 100,

    rejectionRate: decided === 0
      ? null
      : Math.round(rejected / decided * 10000) / 100
  };
}

// ========================================
// COMPLETE BUSINESS WORKFLOW
// ========================================

test("IT37 - Complete three-level business approval journey", async () => {

  const request = await submit();

  const roles = [
    "MANAGER",
    "ADMIN",
    "MANAGER"
  ];

  const approvalIds = [];

  for (let index = 0; index < roles.length; index++) {

    const step = index + 1;

    const item = await assignment(
      request.id,
      step,
      roles[index]
    );

    approvalIds.push(item.approval.id);

    const result = await decision(item);

    const finalStep = step === roles.length;

    assert.equal(result.status, "APPROVED");

    assert.equal(
      result.request.status,
      finalStep ? "APPROVED" : "PENDING"
    );

    const current = await readRequest(
      request.id
    );

    assert.equal(
      current.currentStep,
      finalStep ? step : step + 1
    );

    assert.equal(
      current.status,
      finalStep ? "APPROVED" : "PENDING"
    );

    await verifyAudit(
      item.approval.id,
      "APPROVAL_GRANTED"
    );

    console.log(
      `E2E approval level ${step}: VERIFIED`
    );
  }

  const rows = await prisma.approval.findMany({
    where: { requestId: request.id }
  });

  assert.equal(rows.length, 3);

  assert.equal(
    new Set(rows.map(row => row.workflowStepId)).size,
    3
  );

  assert.ok(
    rows.every(row =>
      row.status === "APPROVED" &&
      row.decidedAt instanceof Date
    )
  );

  const notifications =
    await prisma.notification.findMany({
      where: { requestId: request.id }
    });

  assert.equal(notifications.length, 7);

  assert.equal(
    notifications.filter(
      row => row.type === "APPROVAL_ASSIGNED"
    ).length,
    3
  );

  assert.equal(
    notifications.filter(
      row =>
        row.type === "STEP_APPROVED" &&
        row.userId === employee.id
    ).length,
    2
  );

  const finalNotification = notifications.filter(
    row =>
      row.type === "REQUEST_APPROVED" &&
      row.userId === employee.id
  );

  assert.equal(finalNotification.length, 1);

  await api(
    `/notifications/${finalNotification[0].id}/read`,
    "PATCH",
    200,
    employee.token
  );

  const read = await prisma.notification.findUniqueOrThrow({
    where: { id: finalNotification[0].id }
  });

  assert.equal(read.isRead, true);
  assert.ok(read.readAt instanceof Date);

  assert.equal(
    await prisma.auditLog.count({
      where: {
        entityId: { in: approvalIds },
        action: "APPROVAL_GRANTED",
        outcome: "SUCCESS"
      }
    }),
    3
  );

  await verifyAudit(
    request.id,
    "REQUEST_CREATED"
  );

  console.log(
    "Complete request, approvals, notifications and audit history verified."
  );
});

// ========================================
// REJECTION AT INTERMEDIATE LEVEL
// ========================================

test("IT38 - Intermediate rejection terminates remaining workflow", async () => {

  const request = await submit();

  const first = await assignment(
    request.id, 1, "MANAGER"
  );

  await decision(first);

  const second = await assignment(
    request.id, 2, "ADMIN"
  );

  const rejected = await decision(
    second,
    "reject"
  );

  assert.equal(rejected.status, "REJECTED");

  const current = await readRequest(
    request.id
  );

  assert.equal(current.status, "REJECTED");
  assert.equal(current.currentStep, 2);

  assert.equal(
    await prisma.approval.count({
      where: { requestId: request.id }
    }),
    2
  );

  assert.equal(
    await prisma.approval.count({
      where: {
        requestId: request.id,
        status: "PENDING"
      }
    }),
    0
  );

  assert.equal(
    await prisma.notification.count({
      where: {
        requestId: request.id,
        type: "REQUEST_REJECTED",
        userId: employee.id
      }
    }),
    1
  );

  assert.equal(
    await prisma.notification.count({
      where: {
        requestId: request.id,
        type: "REQUEST_APPROVED"
      }
    }),
    0
  );

  await verifyAudit(
    second.approval.id,
    "APPROVAL_REJECTED"
  );
});

// ========================================
// CONCURRENT APPROVAL SAFETY
// ========================================

test("IT39 - Concurrent approval requests allow only one decision", async () => {

  const request = await submit();

  const first = await assignment(
    request.id, 1, "MANAGER"
  );

  const { default: app } =
    await import("../../src/app.ts");

  const server = app.listen(0, "127.0.0.1");

  try {

    await once(server, "listening");

    const endpoint =
      `http://127.0.0.1:${server.address().port}` +
      `/api/v1/approvals/${first.approval.id}/approve`;

    async function send() {

      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${first.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          comment: "Concurrent decision test."
        }),
        signal: AbortSignal.timeout(15000)
      });

      const body = await response.json();

      assert.equal(
        body.success,
        response.status === 200
      );

      return response.status;
    }

    const attempts = await Promise.allSettled([
      send(),
      send()
    ]);

    assert.ok(
      attempts.every(
        attempt => attempt.status === "fulfilled"
      )
    );

    const statuses = attempts
      .map(attempt => attempt.value)
      .sort((a, b) => a - b);

    console.log(
      "Concurrent HTTP results:",
      statuses.join(", ")
    );

    assert.deepEqual(statuses, [200, 409]);

  } finally {

    if (server.listening) {

      await new Promise((resolve, reject) => {

        server.close(error =>
          error ? reject(error) : resolve()
        );

        server.closeAllConnections();
      });
    }
  }

  const current = await readRequest(
    request.id
  );

  assert.equal(current.status, "PENDING");
  assert.equal(current.currentStep, 2);

  assert.equal(
    await prisma.approval.count({
      where: { requestId: request.id }
    }),
    2
  );

  assert.equal(
    await prisma.approval.count({
      where: {
        requestId: request.id,
        status: "PENDING"
      }
    }),
    1
  );

  assert.equal(
    await prisma.auditLog.count({
      where: {
        entityId: first.approval.id,
        action: "APPROVAL_GRANTED"
      }
    }),
    1
  );

  assert.equal(
    await prisma.notification.count({
      where: {
        requestId: request.id,
        type: "STEP_APPROVED"
      }
    }),
    1
  );

  await assignment(
    request.id, 2, "ADMIN"
  );
});

// ========================================
// ANALYTICS VERIFICATION
// ========================================

test("IT40 - Dashboard metrics reconcile with database records", async () => {

  const dashboard = await api(
    "/analytics/dashboard",
    "GET",
    200,
    admin.token
  );

  const requests = await prisma.request.findMany();
  const approvals = await prisma.approval.findMany();

  const users = await prisma.user.findMany({
    select: {
      role: true,
      isActive: true
    }
  });

  const audit = await prisma.auditLog.findMany({
    select: { outcome: true }
  });

  const notifications =
    await prisma.notification.findMany({
      select: { isRead: true }
    });

  sameFields(
    dashboard.requests,
    statusMetrics(requests)
  );

  sameFields(
    dashboard.approvals,
    statusMetrics(approvals)
  );

  assert.equal(
    dashboard.users.total,
    users.length
  );

  assert.equal(
    dashboard.users.active,
    users.filter(row => row.isActive).length
  );

  for (const role of [
    "ADMIN", "MANAGER", "EMPLOYEE"
  ]) {

    assert.equal(
      dashboard.users.byRole[role],
      users.filter(row => row.role === role).length
    );
  }

  assert.equal(
    dashboard.departments.total,
    await prisma.department.count()
  );

  assert.equal(
    dashboard.requestTypes.total,
    await prisma.requestType.count()
  );

  assert.equal(
    dashboard.workflows.total,
    await prisma.workflow.count()
  );

  assert.equal(
    dashboard.workflows.active,
    await prisma.workflow.count({
      where: { isActive: true }
    })
  );

  sameFields(dashboard.audit, {
    total: audit.length,

    successful: audit.filter(
      row => row.outcome === "SUCCESS"
    ).length,

    failed: audit.filter(
      row => row.outcome === "FAILURE"
    ).length
  });

  sameFields(dashboard.notifications, {
    total: notifications.length,

    read: notifications.filter(
      row => row.isRead
    ).length,

    unread: notifications.filter(
      row => !row.isRead
    ).length
  });

  const requestReport = await api(
    "/analytics/requests",
    "GET",
    200,
    admin.token
  );

  const approvalReport = await api(
    "/analytics/approvals",
    "GET",
    200,
    admin.token
  );

  assert.deepEqual(
    requestReport.metrics,
    dashboard.requests
  );

  assert.deepEqual(
    approvalReport.metrics,
    dashboard.approvals
  );
});

test("IT41 - Date-filtered analytics and empty-period handling", async () => {

  const sample = await prisma.request.findFirstOrThrow({
    orderBy: { createdAt: "desc" }
  });

  const timestamp = sample.createdAt.toISOString();

  const query = new URLSearchParams({
    from: timestamp,
    to: timestamp
  });

  const report = await api(
    `/analytics/requests?${query}`,
    "GET",
    200,
    admin.token
  );

  const matching = await prisma.request.findMany({
    where: {
      createdAt: {
        gte: sample.createdAt,
        lte: sample.createdAt
      }
    }
  });

  assert.ok(matching.length > 0);

  sameFields(
    report.metrics,
    statusMetrics(matching)
  );

  assert.equal(
    report.period.basis,
    "createdAt"
  );

  const future = new Date(
    Date.now() + 86400000
  ).toISOString();

  const emptyQuery = new URLSearchParams({
    from: future
  });

  const empty = await api(
    `/analytics/dashboard?${emptyQuery}`,
    "GET",
    200,
    admin.token
  );

  assert.equal(empty.requests.total, 0);
  assert.equal(empty.approvals.total, 0);
  assert.equal(empty.requests.approvalRate, null);
  assert.equal(empty.requests.rejectionRate, null);
  assert.equal(empty.approvals.approvalRate, null);

  await api(
    "/analytics/requests?from=invalid-date",
    "GET",
    400,
    admin.token
  );
});

test("IT42 - Analytics reports and administrator-only access", async () => {

  const departmentReport = await api(
    "/analytics/departments",
    "GET",
    200,
    admin.token
  );

  const row = departmentReport.departments.find(
    item => item.departmentId === department.id
  );

  assert.ok(row);

  assert.equal(
    row.departmentName,
    department.name
  );

  assert.equal(row.users.total, 2);

  const requests = await prisma.request.findMany({
    where: { userId: employee.id }
  });

  sameFields(
    row.requests,
    statusMetrics(requests)
  );

  const workflowReport = await api(
    "/analytics/workflows",
    "GET",
    200,
    admin.token
  );

  assert.ok(
    Array.isArray(workflowReport.workflows)
  );

  assert.ok(
    workflowReport.workflows.some(
      item => item.workflowId === workflow.id
    )
  );

  for (const endpoint of [
    "/analytics/dashboard",
    "/analytics/requests",
    "/analytics/approvals",
    "/analytics/departments",
    "/analytics/workflows"
  ]) {

    await api(
      endpoint,
      "GET",
      403,
      employee.token
    );

    await api(
      endpoint,
      "GET",
      403,
      manager.token
    );

    await api(
      endpoint,
      "GET",
      401
    );
  }
});