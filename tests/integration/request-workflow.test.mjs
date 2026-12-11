import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  prisma,
  startTestApp,
  stopTestApp,
  seedUser,
  verifyAudit,
  api
} from "../helpers/integration.mjs";

let admin;
let manager;
let employee;
let outsider;
let department;

function uniqueName(prefix) {
  return `${prefix} ${randomUUID()}`;
}

const defaultSteps = [
  { stepOrder: 1, approverRole: "MANAGER" },
  { stepOrder: 2, approverRole: "ADMIN" }
];

before(async () => {

  await startTestApp();

  department = await prisma.department.create({
    data: {
      name: uniqueName("Engineering")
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
});

after(async () => {
  await stopTestApp();
});

async function createType() {

  return api(
    "/request-types",
    "POST",
    201,
    admin.token,
    {
      name: uniqueName("Request Type"),
      description: "Synthetic integration request type."
    }
  );
}

async function createWorkflow(
  type,
  steps = defaultSteps
) {

  return api(
    "/workflows",
    "POST",
    201,
    admin.token,
    {
      name: uniqueName("Approval Workflow"),
      description: "Synthetic integration workflow.",
      requestTypeId: type.id,
      steps
    }
  );
}

async function createConfiguration(
  steps = defaultSteps
) {

  const type = await createType();

  const workflow = await createWorkflow(
    type,
    steps
  );

  const created = await prisma.workflow.findUniqueOrThrow({
    where: { id: workflow.id }
  });

  assert.equal(created.isActive, false);

  const activated = await api(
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

  await verifyAudit(
    workflow.id,
    "WORKFLOW_STATUS_CHANGED"
  );

  assert.equal(activated.id, workflow.id);

  return {
    type,
    workflow: activated
  };
}

function requestPayload(typeId) {

  return {
    title: uniqueName("Purchase Request"),
    description:
      "Synthetic employee request for integration testing.",
    requestTypeId: typeId
  };
}

async function submitRequest(
  type,
  actor = employee
) {

  return api(
    "/requests",
    "POST",
    201,
    actor.token,
    requestPayload(type.id)
  );
}

async function businessCounts() {

  return {
    requests: await prisma.request.count(),
    approvals: await prisma.approval.count(),
    notifications: await prisma.notification.count(),
    audits: await prisma.auditLog.count()
  };
}

// ========================================
// REQUEST TYPE MANAGEMENT
// ========================================

test("IT13 - Request type creation and update", async () => {

  const type = await createType();

  const description =
    "Updated integration request type.";

  await api(
    `/request-types/${type.id}`,
    "PATCH",
    200,
    admin.token,
    { description }
  );

  const stored =
    await prisma.requestType.findUniqueOrThrow({
      where: { id: type.id }
    });

  assert.equal(
    stored.description,
    description
  );

  const detail = await api(
    `/request-types/${type.id}`,
    "GET",
    200,
    employee.token
  );

  assert.equal(detail.id, type.id);

  assert.equal(
    detail.description,
    description
  );

  await api(
    "/request-types",
    "GET",
    200,
    employee.token
  );

  await verifyAudit(
    type.id,
    "REQUEST_TYPE_CREATED"
  );

  await verifyAudit(
    type.id,
    "REQUEST_TYPE_UPDATED"
  );
});

test("IT14 - Unauthorized request type and workflow writes", async () => {

  const type = await createType();

  const beforeTypes =
    await prisma.requestType.count();

  const beforeWorkflows =
    await prisma.workflow.count();

  const beforeAudits =
    await prisma.auditLog.count();

  for (const actor of [employee, manager]) {

    await api(
      "/request-types",
      "POST",
      403,
      actor.token,
      {
        name: uniqueName("Unauthorized Type")
      }
    );

    await api(
      `/request-types/${type.id}`,
      "PATCH",
      403,
      actor.token,
      {
        description: "Unauthorized modification"
      }
    );

    await api(
      "/workflows",
      "POST",
      403,
      actor.token,
      {
        name: uniqueName("Unauthorized Workflow"),
        description: "Unauthorized workflow creation.",
        requestTypeId: type.id,
        steps: defaultSteps
      }
    );
  }

  assert.equal(
    await prisma.requestType.count(),
    beforeTypes
  );

  assert.equal(
    await prisma.workflow.count(),
    beforeWorkflows
  );

  assert.equal(
    await prisma.auditLog.count(),
    beforeAudits
  );

  const unchanged =
    await prisma.requestType.findUniqueOrThrow({
      where: { id: type.id }
    });

  assert.equal(
    unchanged.description,
    type.description
  );
});

// ========================================
// WORKFLOW MANAGEMENT
// ========================================

test("IT15 - Workflow lifecycle and step replacement", async () => {

  const { workflow } =
    await createConfiguration([
      { stepOrder: 1, approverRole: "ADMIN" }
    ]);

  const oldSteps =
    await prisma.workflowStep.findMany({
      where: { workflowId: workflow.id }
    });

  assert.equal(oldSteps.length, 1);

  await api(
    `/workflows/${workflow.id}/status`,
    "PATCH",
    200,
    admin.token,
    { isActive: false }
  );

  await api(
    `/workflows/${workflow.id}`,
    "PATCH",
    200,
    admin.token,
    {
      description: "Updated multi-level approval workflow.",
      steps: defaultSteps
    }
  );

  const steps =
    await prisma.workflowStep.findMany({
      where: { workflowId: workflow.id },
      orderBy: { stepOrder: "asc" }
    });

  assert.deepEqual(
    steps.map(step => step.approverRole),
    ["MANAGER", "ADMIN"]
  );

  assert.deepEqual(
    steps.map(step => step.stepOrder),
    [1, 2]
  );

  assert.equal(
    await prisma.workflowStep.count({
      where: {
        id: {
          in: oldSteps.map(step => step.id)
        }
      }
    }),
    0
  );

  await api(
    `/workflows/${workflow.id}/status`,
    "PATCH",
    200,
    admin.token,
    { isActive: true }
  );

  const detail = await api(
    `/workflows/${workflow.id}`,
    "GET",
    200,
    admin.token
  );

  assert.equal(detail.isActive, true);
  assert.equal(detail.steps.length, 2);

  await verifyAudit(
    workflow.id,
    "WORKFLOW_CREATED"
  );

  await verifyAudit(
    workflow.id,
    "WORKFLOW_UPDATED"
  );

  await verifyAudit(
    workflow.id,
    "WORKFLOW_STATUS_CHANGED"
  );
});

test("IT16 - Invalid workflow configuration rejected", async () => {

  const type = await createType();

  const beforeWorkflows =
    await prisma.workflow.count();

  const beforeSteps =
    await prisma.workflowStep.count();

  const beforeAudits =
    await prisma.auditLog.count();

  for (const steps of [
    [],
    [
      { stepOrder: 2, approverRole: "MANAGER" }
    ],
    [
      { stepOrder: 1, approverRole: "EMPLOYEE" }
    ],
    [
      { stepOrder: 1, approverRole: "MANAGER" },
      { stepOrder: 1, approverRole: "ADMIN" }
    ]
  ]) {

    await api(
      "/workflows",
      "POST",
      400,
      admin.token,
      {
        name: uniqueName("Invalid Workflow"),
        description: "Invalid synthetic configuration.",
        requestTypeId: type.id,
        steps
      }
    );
  }

  assert.equal(
    await prisma.workflow.count(),
    beforeWorkflows
  );

  assert.equal(
    await prisma.workflowStep.count(),
    beforeSteps
  );

  assert.equal(
    await prisma.auditLog.count(),
    beforeAudits
  );
});

// ========================================
// REQUEST SUBMISSION
// ========================================

test("IT17 - Request submission and automatic approval assignment", async () => {

  const { type, workflow } =
    await createConfiguration();

  const request = await submitRequest(type);

  assert.equal(request.status, "PENDING");
  assert.equal(request.currentStep, 1);
  assert.equal(request.userId, employee.id);
  assert.equal(request.workflowId, workflow.id);
  assert.equal(request.requestTypeId, type.id);
  assert.equal(request._count.approvals, 1);

  const approvals =
    await prisma.approval.findMany({
      where: { requestId: request.id }
    });

  assert.equal(approvals.length, 1);

  assert.equal(
    approvals[0].approverId,
    manager.id
  );

  assert.equal(
    approvals[0].status,
    "PENDING"
  );

  const step =
    await prisma.workflowStep.findUniqueOrThrow({
      where: {
        id: approvals[0].workflowStepId
      }
    });

  assert.equal(step.stepOrder, 1);
  assert.equal(step.approverRole, "MANAGER");

  const notifications =
    await prisma.notification.findMany({
      where: { requestId: request.id }
    });

  assert.equal(notifications.length, 2);

  assert.ok(
    notifications.some(item =>
      item.type === "REQUEST_SUBMITTED" &&
      item.userId === employee.id
    )
  );

  assert.ok(
    notifications.some(item =>
      item.type === "APPROVAL_ASSIGNED" &&
      item.userId === manager.id
    )
  );

  const detail = await api(
    `/requests/${request.id}`,
    "GET",
    200,
    employee.token
  );

  assert.deepEqual(detail, request);

  await verifyAudit(
    request.id,
    "REQUEST_CREATED"
  );
});

test("IT18 - Request ownership and role-based data isolation", async () => {

  const { type } =
    await createConfiguration();

  const request = await submitRequest(type);

  await api(
    `/requests/${request.id}`,
    "GET",
    200,
    employee.token
  );

  await api(
    `/requests/${request.id}`,
    "GET",
    200,
    admin.token
  );

  for (const actor of [outsider, manager]) {

    await api(
      `/requests/${request.id}`,
      "GET",
      404,
      actor.token
    );

    await api(
      `/requests/${request.id}`,
      "PATCH",
      404,
      actor.token,
      { title: "Unauthorized modification" }
    );
  }

  const ownerList = await api(
    "/requests?limit=100",
    "GET",
    200,
    employee.token
  );

  assert.ok(
    ownerList.requests.some(
      item => item.id === request.id
    )
  );

  assert.ok(
    ownerList.requests.every(
      item => item.userId === employee.id
    )
  );

  const outsiderList = await api(
    "/requests?limit=100",
    "GET",
    200,
    outsider.token
  );

  assert.ok(
    !outsiderList.requests.some(
      item => item.id === request.id
    )
  );

  const unchanged =
    await prisma.request.findUniqueOrThrow({
      where: { id: request.id }
    });

  assert.equal(unchanged.title, request.title);
  assert.equal(unchanged.status, "PENDING");
});

test("IT19 - Missing and inactive workflows block submission", async () => {

  const type = await createType();

  let baseline = await businessCounts();

  await api(
    "/requests",
    "POST",
    409,
    employee.token,
    requestPayload(type.id)
  );

  assert.deepEqual(
    await businessCounts(),
    baseline
  );

  const workflow =
    await createWorkflow(type);

  await api(
    `/workflows/${workflow.id}/status`,
    "PATCH",
    200,
    admin.token,
    { isActive: true }
  );

  const active = await prisma.workflow.findUniqueOrThrow({
    where: { id: workflow.id }
  });

  assert.equal(active.isActive, true);

  await api(
    `/workflows/${workflow.id}/status`,
    "PATCH",
    200,
    admin.token,
    { isActive: false }
  );

  const inactive = await prisma.workflow.findUniqueOrThrow({
    where: { id: workflow.id }
  });

  assert.equal(inactive.isActive, false);

  baseline = await businessCounts();

  await api(
    "/requests",
    "POST",
    409,
    employee.token,
    requestPayload(type.id)
  );

  assert.deepEqual(
    await businessCounts(),
    baseline
  );
});

test("IT20 - Missing eligible manager prevents request creation", async () => {

  const isolatedDepartment =
    await prisma.department.create({
      data: {
        name: uniqueName("No Manager Department")
      }
    });

  const isolatedEmployee =
    await seedUser(
      "EMPLOYEE",
      isolatedDepartment.id
    );

  const { type } =
    await createConfiguration();

  const baseline = await businessCounts();

  await api(
    "/requests",
    "POST",
    409,
    isolatedEmployee.token,
    requestPayload(type.id)
  );

  assert.deepEqual(
    await businessCounts(),
    baseline
  );
});

// ========================================
// REQUEST UPDATES AND CANCELLATION
// ========================================

test("IT21 - Submitted requests cannot be edited", async () => {

  const { type } =
    await createConfiguration();

  const request = await submitRequest(type);

  const baseline = await businessCounts();

  await api(
    `/requests/${request.id}`,
    "PATCH",
    409,
    employee.token,
    {
      title: "Blocked modification"
    }
  );

  const stored =
    await prisma.request.findUniqueOrThrow({
      where: { id: request.id }
    });

  assert.equal(stored.title, request.title);
  assert.equal(stored.status, "PENDING");

  assert.deepEqual(
    await businessCounts(),
    baseline
  );
});

test("IT22 - Legacy request without approvals can be updated", async () => {

  const { type, workflow } =
    await createConfiguration();

  // Synthetic legacy fixture, intentionally
  // created without an assigned approval.

  const request = await prisma.request.create({
    data: {
      ...requestPayload(type.id),
      userId: employee.id,
      workflowId: workflow.id,
      status: "PENDING",
      currentStep: 1
    }
  });

  const title = "Updated Legacy Request";

  const updated = await api(
    `/requests/${request.id}`,
    "PATCH",
    200,
    employee.token,
    { title }
  );

  assert.equal(updated.title, title);
  assert.equal(updated._count.approvals, 0);

  const stored =
    await prisma.request.findUniqueOrThrow({
      where: { id: request.id }
    });

  assert.equal(stored.title, title);

  await verifyAudit(
    request.id,
    "REQUEST_UPDATED"
  );
});

test("IT23 - Request cancellation and related approval cleanup", async () => {

  const { type } =
    await createConfiguration();

  const request = await submitRequest(type);

  const baseline = await businessCounts();

  await api(
    `/requests/${request.id}/cancel`,
    "PATCH",
    404,
    outsider.token
  );

  assert.deepEqual(
    await businessCounts(),
    baseline
  );

  const cancelled = await api(
    `/requests/${request.id}/cancel`,
    "PATCH",
    200,
    employee.token
  );

  assert.equal(cancelled.status, "CANCELLED");

  const stored =
    await prisma.request.findUniqueOrThrow({
      where: { id: request.id }
    });

  assert.equal(stored.status, "CANCELLED");

  const approvals =
    await prisma.approval.findMany({
      where: { requestId: request.id }
    });

  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].status, "CANCELLED");

  assert.equal(
    approvals[0].approverId,
    manager.id
  );

  assert.ok(
    approvals[0].decidedAt instanceof Date
  );

  const cancellationNotifications =
    await prisma.notification.findMany({
      where: {
        requestId: request.id,
        type: "REQUEST_CANCELLED"
      }
    });

  assert.equal(
    cancellationNotifications.length,
    1
  );

  assert.equal(
    cancellationNotifications[0].userId,
    approvals[0].approverId
  );

  assert.equal(
    cancellationNotifications[0].isRead,
    false
  );

  console.log(
    "IT23 - Cancellation notification delivered to assigned approver"
  );

  await verifyAudit(
    request.id,
    "REQUEST_CANCELLED"
  );
});

test("IT24 - Invalid request data and unknown request type rejected", async () => {

  const { type } =
    await createConfiguration();

  const baseline = await businessCounts();

  for (const extra of [
    { title: "x" },
    { status: "APPROVED" },
    { userId: outsider.id },
    { currentStep: 2 },
    { requestTypeId: "invalid-id" }
  ]) {

    await api(
      "/requests",
      "POST",
      400,
      employee.token,
      {
        ...requestPayload(type.id),
        ...extra
      }
    );
  }

  await api(
    "/requests",
    "POST",
    404,
    employee.token,
    requestPayload(randomUUID())
  );

  await api(
    `/requests/${randomUUID()}`,
    "GET",
    404,
    employee.token
  );

  assert.deepEqual(
    await businessCounts(),
    baseline
  );
});