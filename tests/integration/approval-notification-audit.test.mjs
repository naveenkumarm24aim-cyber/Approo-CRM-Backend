import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

import {
  prisma,
  startTestApp,
  stopTestApp,
  seedUser,
  generateToken,
  verifyAudit,
  api
} from "../helpers/integration.mjs";

let admin;
let manager;
let employee;
let outsider;
let otherManager;
let singleLevel;
let multiLevel;

function uniqueName(prefix) {
  return `${prefix} ${randomUUID()}`;
}

async function configuration(roles) {

  const type = await api(
    "/request-types",
    "POST",
    201,
    admin.token,
    {
      name: uniqueName("Approval Type"),
      description: "Synthetic approval integration type."
    }
  );

  const workflow = await api(
    "/workflows",
    "POST",
    201,
    admin.token,
    {
      name: uniqueName("Approval Workflow"),
      description: "Synthetic approval integration workflow.",
      requestTypeId: type.id,
      steps: roles.map((role, index) => ({
        stepOrder: index + 1,
        approverRole: role
      }))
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

  return { type, workflow };
}

before(async () => {

  await startTestApp();

  const department = await prisma.department.create({
    data: {
      name: uniqueName("Approval Department")
    }
  });

  admin = await seedUser("ADMIN");

  manager = await seedUser(
    "MANAGER",
    department.id
  );

  employee = await seedUser(
    "EMPLOYEE",
    department.id
  );

  outsider = await seedUser("EMPLOYEE");

  const otherDepartment =
    await prisma.department.create({
      data: {
        name: uniqueName("Other Department")
      }
    });

  otherManager = await seedUser(
    "MANAGER",
    otherDepartment.id
  );

  singleLevel = await configuration([
    "MANAGER"
  ]);

  multiLevel = await configuration([
    "MANAGER",
    "ADMIN"
  ]);
});

after(async () => {
  await stopTestApp();
});

async function submit(config = singleLevel) {

  const request = await api(
    "/requests",
    "POST",
    201,
    employee.token,
    {
      title: uniqueName("Approval Request"),
      description: "Synthetic approval integration request.",
      requestTypeId: config.type.id
    }
  );

  assert.equal(request.status, "PENDING");
  assert.equal(request.currentStep, 1);

  return request;
}

async function pending(requestId, expectedRole) {

  const approvals = await prisma.approval.findMany({
    where: {
      requestId,
      status: "PENDING"
    }
  });

  assert.equal(approvals.length, 1);

  const approval = approvals[0];

  const actor = await prisma.user.findUniqueOrThrow({
    where: { id: approval.approverId },
    select: {
      id: true,
      role: true,
      tokenVersion: true,
      isActive: true
    }
  });

  assert.equal(actor.role, expectedRole);
  assert.equal(actor.isActive, true);

  if (expectedRole === "MANAGER") {
    assert.equal(actor.id, manager.id);
  }

  return {
    approval,
    actor,
    token: generateToken(
      actor.id,
      actor.tokenVersion
    )
  };
}

async function decide(
  assignment,
  decision = "approve",
  comment = "Integration decision"
) {

  return api(
    `/approvals/${assignment.approval.id}/${decision}`,
    "PATCH",
    200,
    assignment.token,
    { comment }
  );
}

async function storedRequest(id) {

  return prisma.request.findUniqueOrThrow({
    where: { id }
  });
}

async function notification(
  requestId,
  type,
  userId
) {

  const rows = await prisma.notification.findMany({
    where: {
      requestId,
      type,
      userId
    }
  });

  assert.equal(
    rows.length,
    1,
    `Expected exactly one ${type} notification`
  );

  return rows[0];
}

async function snapshot(requestId) {

  return {
    request: await storedRequest(requestId),

    approvals: await prisma.approval.findMany({
      where: { requestId },
      orderBy: { id: "asc" }
    }),

    notifications: await prisma.notification.findMany({
      where: { requestId },
      orderBy: { id: "asc" }
    }),

    auditCount: await prisma.auditLog.count()
  };
}

// ========================================
// APPROVAL ENGINE
// ========================================

test("IT25 - Single-level approval completion", async () => {

  const request = await submit();

  const assignment = await pending(
    request.id,
    "MANAGER"
  );

  const comment = uniqueName("Approved");

  const result = await decide(
    assignment,
    "approve",
    comment
  );

  assert.equal(result.status, "APPROVED");
  assert.equal(result.request.status, "APPROVED");
  assert.equal(result.request.currentStep, 1);
  assert.equal(result.comment, comment);

  const stored = await storedRequest(request.id);

  assert.equal(stored.status, "APPROVED");

  const approval = await prisma.approval.findUniqueOrThrow({
    where: {
      id: assignment.approval.id
    }
  });

  assert.equal(approval.status, "APPROVED");
  assert.ok(approval.decidedAt instanceof Date);

  assert.equal(
    await prisma.approval.count({
      where: { requestId: request.id }
    }),
    1
  );

  await notification(
    request.id,
    "REQUEST_APPROVED",
    employee.id
  );

  await verifyAudit(
    approval.id,
    "APPROVAL_GRANTED"
  );

  const detail = await api(
    `/approvals/${approval.id}`,
    "GET",
    200,
    assignment.token
  );

  assert.deepEqual(detail, result);
});

test("IT26 - Multi-level approval progression", async () => {

  const request = await submit(multiLevel);

  const first = await pending(
    request.id,
    "MANAGER"
  );

  const firstResult = await decide(first);

  assert.equal(firstResult.status, "APPROVED");
  assert.equal(firstResult.request.status, "PENDING");
  assert.equal(firstResult.request.currentStep, 2);

  await notification(
    request.id,
    "STEP_APPROVED",
    employee.id
  );

  const second = await pending(
    request.id,
    "ADMIN"
  );

  await notification(
    request.id,
    "APPROVAL_ASSIGNED",
    second.actor.id
  );

  const finalResult = await decide(second);

  assert.equal(finalResult.status, "APPROVED");
  assert.equal(finalResult.request.status, "APPROVED");
  assert.equal(finalResult.request.currentStep, 2);

  const stored = await storedRequest(request.id);

  assert.equal(stored.status, "APPROVED");
  assert.equal(stored.currentStep, 2);

  assert.equal(
    await prisma.approval.count({
      where: {
        requestId: request.id,
        status: "APPROVED"
      }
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

  await notification(
    request.id,
    "REQUEST_APPROVED",
    employee.id
  );

  await verifyAudit(
    first.approval.id,
    "APPROVAL_GRANTED"
  );

  await verifyAudit(
    second.approval.id,
    "APPROVAL_GRANTED"
  );
});

test("IT27 - Rejection stops workflow progression", async () => {

  const request = await submit(multiLevel);

  const assignment = await pending(
    request.id,
    "MANAGER"
  );

  const baseline = await snapshot(request.id);

  await api(
    `/approvals/${assignment.approval.id}/reject`,
    "PATCH",
    400,
    assignment.token,
    {}
  );

  assert.deepEqual(
    await snapshot(request.id),
    baseline
  );

  const reason = uniqueName("Insufficient information");

  const result = await decide(
    assignment,
    "reject",
    reason
  );

  assert.equal(result.status, "REJECTED");
  assert.equal(result.request.status, "REJECTED");
  assert.equal(result.comment, reason);

  const stored = await storedRequest(request.id);

  assert.equal(stored.status, "REJECTED");
  assert.equal(stored.currentStep, 1);

  assert.equal(
    await prisma.approval.count({
      where: { requestId: request.id }
    }),
    1
  );

  await notification(
    request.id,
    "REQUEST_REJECTED",
    employee.id
  );

  await verifyAudit(
    assignment.approval.id,
    "APPROVAL_REJECTED"
  );
});

test("IT28 - Duplicate and conflicting decisions blocked", async () => {

  const request = await submit();

  const assignment = await pending(
    request.id,
    "MANAGER"
  );

  await decide(assignment);

  const baseline = await snapshot(request.id);

  await api(
    `/approvals/${assignment.approval.id}/approve`,
    "PATCH",
    409,
    assignment.token,
    {}
  );

  await api(
    `/approvals/${assignment.approval.id}/reject`,
    "PATCH",
    409,
    assignment.token,
    {
      comment: "Conflicting rejection"
    }
  );

  assert.deepEqual(
    await snapshot(request.id),
    baseline
  );
});

test("IT29 - Approval ownership and authorization", async () => {

  const request = await submit();

  const assignment = await pending(
    request.id,
    "MANAGER"
  );

  const id = assignment.approval.id;

  const baseline = await snapshot(request.id);

  await api(
    `/approvals/${id}/approve`,
    "PATCH",
    403,
    employee.token,
    {}
  );

  await api(
    `/approvals/${id}/approve`,
    "PATCH",
    404,
    otherManager.token,
    {}
  );

  await api(
    `/approvals/${id}`,
    "GET",
    404,
    admin.token
  );

  await api(
    `/approvals/${id}/approve`,
    "PATCH",
    404,
    admin.token,
    {}
  );

  const ownList = await api(
    `/approvals?requestId=${request.id}`,
    "GET",
    200,
    manager.token
  );

  assert.equal(ownList.approvals.length, 1);
  assert.equal(ownList.approvals[0].id, id);

  const foreignList = await api(
    `/approvals?requestId=${request.id}`,
    "GET",
    200,
    otherManager.token
  );

  assert.equal(foreignList.approvals.length, 0);

  assert.deepEqual(
    await snapshot(request.id),
    baseline
  );
});

test("IT30 - Cancellation after approval decision blocked", async () => {

  const request = await submit(multiLevel);

  const assignment = await pending(
    request.id,
    "MANAGER"
  );

  await decide(assignment);

  const baseline = await snapshot(request.id);

  await api(
    `/requests/${request.id}/cancel`,
    "PATCH",
    409,
    employee.token
  );

  assert.deepEqual(
    await snapshot(request.id),
    baseline
  );

  assert.equal(baseline.request.status, "PENDING");
  assert.equal(baseline.request.currentStep, 2);
});

// ========================================
// NOTIFICATION ENGINE
// ========================================

test("IT31 - Notification ownership and list filtering", async () => {

  const request = await submit();

  const item = await notification(
    request.id,
    "REQUEST_SUBMITTED",
    employee.id
  );

  const list = await api(
    `/notifications?requestId=${request.id}&isRead=false`,
    "GET",
    200,
    employee.token
  );

  assert.equal(list.notifications.length, 1);
  assert.equal(list.notifications[0].id, item.id);

  const detail = await api(
    `/notifications/${item.id}`,
    "GET",
    200,
    employee.token
  );

  assert.equal(detail.id, item.id);
  assert.equal(detail.isRead, false);

  await api(
    `/notifications/${item.id}`,
    "GET",
    404,
    outsider.token
  );

  const foreignList = await api(
    `/notifications?requestId=${request.id}`,
    "GET",
    200,
    outsider.token
  );

  assert.equal(foreignList.notifications.length, 0);
});

test("IT32 - Mark notification read with ownership checks", async () => {

  const request = await submit();

  const item = await notification(
    request.id,
    "REQUEST_SUBMITTED",
    employee.id
  );

  assert.equal(item.isRead, false);
  assert.equal(item.readAt, null);

  await api(
    `/notifications/${item.id}/read`,
    "PATCH",
    404,
    outsider.token
  );

  const unchanged =
    await prisma.notification.findUniqueOrThrow({
      where: { id: item.id }
    });

  assert.deepEqual(unchanged, item);

  await api(
    `/notifications/${item.id}/read`,
    "PATCH",
    200,
    employee.token
  );

  const updated =
    await prisma.notification.findUniqueOrThrow({
      where: { id: item.id }
    });

  assert.equal(updated.isRead, true);
  assert.ok(updated.readAt instanceof Date);
});

test("IT33 - Read-all notifications remain owner scoped", async () => {

  const request = await submit();

  const managerItem = await notification(
    request.id,
    "APPROVAL_ASSIGNED",
    manager.id
  );

  const beforeCount = await prisma.notification.count({
    where: {
      userId: employee.id,
      isRead: false
    }
  });

  assert.ok(beforeCount > 0);

  await api(
    "/notifications/read-all",
    "PATCH",
    200,
    employee.token
  );

  assert.equal(
    await prisma.notification.count({
      where: {
        userId: employee.id,
        isRead: false
      }
    }),
    0
  );

  const readItems = await prisma.notification.findMany({
    where: {
      userId: employee.id,
      isRead: true
    }
  });

  assert.ok(
    readItems.every(
      item => item.readAt instanceof Date
    )
  );

  const unchangedManagerItem =
    await prisma.notification.findUniqueOrThrow({
      where: { id: managerItem.id }
    });

  assert.deepEqual(
    unchangedManagerItem,
    managerItem
  );
});

// ========================================
// AUDIT HISTORY AND PROTECTION
// ========================================

test("IT34 - Approval audit details and privacy", async () => {

  const request = await submit();

  const assignment = await pending(
    request.id,
    "MANAGER"
  );

  const privateComment = uniqueName("Private comment");

  await decide(
    assignment,
    "approve",
    privateComment
  );

  const entityId = assignment.approval.id;

  const records = await prisma.auditLog.findMany({
    where: {
      entityId,
      action: "APPROVAL_GRANTED",
      entity: "APPROVAL",
      outcome: "SUCCESS"
    }
  });

  assert.equal(records.length, 1);

  const record = records[0];

  assert.equal(record.userId, manager.id);
  assert.equal(record.actorRole, "MANAGER");
  assert.equal(record.details.approvalId, entityId);
  assert.equal(record.details.requestId, request.id);
  assert.equal(record.details.newStatus, "APPROVED");
  assert.equal(record.details.previousStatus, "PENDING");

  const result = await api(
    `/audit-logs?entityId=${entityId}&action=APPROVAL_GRANTED`,
    "GET",
    200,
    admin.token
  );

  assert.equal(result.auditLogs.length, 1);
  assert.equal(result.auditLogs[0].id, record.id);

  const detail = await api(
    `/audit-logs/${record.id}`,
    "GET",
    200,
    admin.token
  );

  assert.equal(detail.id, record.id);

  for (const value of [
    privateComment,
    assignment.token,
    employee.password
  ]) {

    assert.ok(
      !JSON.stringify([record, result, detail])
        .includes(value),
      "Sensitive fixture value appeared in audit history"
    );
  }

  await api(
    `/audit-logs/${record.id}`,
    "GET",
    403,
    manager.token
  );

  await api(
    "/audit-logs",
    "GET",
    403,
    employee.token
  );
});

test("IT35 - Legacy audit sanitization and read-only API", async () => {

  const secret = uniqueName("Synthetic private value");

  const fixture = await prisma.auditLog.create({
    data: {
      action: "LOGIN_FAILED",
      entity: "AUTH",
      entityId: randomUUID(),
      outcome: "FAILURE",
      details: {
        targetUserId: employee.id,
        password: secret,
        token: secret,
        currentStep: -10,
        nested: { password: secret }
      }
    }
  });

  const detail = await api(
    `/audit-logs/${fixture.id}`,
    "GET",
    200,
    admin.token
  );

  assert.deepEqual(
    detail.details,
    { targetUserId: employee.id }
  );

  const list = await api(
    `/audit-logs?entityId=${fixture.entityId}`,
    "GET",
    200,
    admin.token
  );

  assert.equal(list.auditLogs.length, 1);

  assert.deepEqual(
    list.auditLogs[0].details,
    { targetUserId: employee.id }
  );

  const count = await prisma.auditLog.count();

  await api(
    "/audit-logs",
    "POST",
    404,
    admin.token,
    {}
  );

  for (const method of ["PATCH", "PUT", "DELETE"]) {

    await api(
      `/audit-logs/${fixture.id}`,
      method,
      404,
      admin.token,
      method === "DELETE"
        ? undefined
        : { outcome: "SUCCESS" }
    );
  }

  const stored =
    await prisma.auditLog.findUniqueOrThrow({
      where: { id: fixture.id }
    });

  assert.deepEqual(stored, fixture);
  assert.equal(await prisma.auditLog.count(), count);
});

test("IT36 - Database-level audit tampering denied", async () => {

  const url = new URL(process.env.DATABASE_URL);

  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.port, "5432");
  assert.equal(url.pathname, "/approo_test_db");
  assert.equal(url.username, "approo_test_runtime");

  const fixture = await prisma.auditLog.create({
    data: {
      action: "LOGIN_FAILED",
      entity: "AUTH",
      entityId: randomUUID(),
      outcome: "FAILURE",
      details: {}
    }
  });

  const client = new pg.Client({
    connectionString: url.toString(),
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
    lock_timeout: 2000
  });

  let transaction = false;

  try {

    await client.connect();

    const identity = await client.query(`
      SELECT current_user AS username,
             current_database() AS database
    `);

    assert.equal(
      identity.rows[0].username,
      "approo_test_runtime"
    );

    assert.equal(
      identity.rows[0].database,
      "approo_test_db"
    );

    await client.query("BEGIN");

    transaction = true;

    const operations = [
      [
        'UPDATE public."AuditLog" SET action = $1 WHERE id = $2',
        ["LOGIN_SUCCESS", fixture.id]
      ],
      [
        'DELETE FROM public."AuditLog" WHERE id = $1',
        [fixture.id]
      ],
      [
        'TRUNCATE TABLE public."AuditLog"',
        []
      ],
      [
        'ALTER TABLE public."AuditLog" ADD COLUMN approo_test_probe TEXT',
        []
      ]
    ];

    for (const [sql, params] of operations) {

      await client.query("SAVEPOINT audit_probe");

      try {

        await assert.rejects(
          () => client.query(sql, params),
          error => error.code === "42501"
        );

      } finally {

        await client.query(
          "ROLLBACK TO SAVEPOINT audit_probe"
        );

        await client.query(
          "RELEASE SAVEPOINT audit_probe"
        );
      }
    }

    await client.query("ROLLBACK");

    transaction = false;

  } finally {

    try {

      if (transaction) {
        await client.query("ROLLBACK");
      }

    } finally {

      await client.end();
    }
  }

  const stored = await prisma.auditLog.findUniqueOrThrow({
    where: { id: fixture.id }
  });

  assert.deepEqual(stored, fixture);
});