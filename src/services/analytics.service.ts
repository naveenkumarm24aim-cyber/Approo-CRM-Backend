import { prisma } from "../config/database.js";
import { AuthError } from "./auth.service.js";
import { Prisma } from "../generated/prisma/client.js";

import type {
  AnalyticsRange,
  AnalyticsPeriod,
  AnalyticsResult,
  StatusCounts,
  RequestMetrics,
  ApprovalMetrics,
  UserMetrics,
  WorkflowMetrics,
  AuditMetrics,
  NotificationMetrics,
  DashboardAnalytics
} from "../types/analytics.types.js";

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function percentage(
  numerator: number,
  denominator: number
): number | null {
  return denominator === 0
    ? null
    : round((numerator / denominator) * 100);
}

function validateRange(range: AnalyticsRange) {
  if (
    (range.from && !Number.isFinite(range.from.getTime())) ||
    (range.to && !Number.isFinite(range.to.getTime()))
  ) {
    throw new AuthError(400, "Invalid analytics date range");
  }

  if (
    range.from &&
    range.to &&
    range.from.getTime() > range.to.getTime()
  ) {
    throw new AuthError(400, "From date must not exceed to date");
  }
}

function getPeriod(range: AnalyticsRange): AnalyticsPeriod {
  return {
    from: range.from ?? null,
    to: range.to ?? null,
    basis: "createdAt"
  };
}

function dateWhere(range: AnalyticsRange) {
  if (!range.from && !range.to) {
    return {};
  }

  return {
    createdAt: {
      ...(range.from ? { gte: range.from } : {}),
      ...(range.to ? { lte: range.to } : {})
    }
  };
}

async function requireAnalyticsAdmin(
  tx: Prisma.TransactionClient,
  actorId: string
) {
  const actor = await tx.user.findUnique({
    where: { id: actorId },
    select: {
      role: true,
      isActive: true
    }
  });

  if (!actor || !actor.isActive) {
    throw new AuthError(401, "Unauthorized");
  }

  if (actor.role !== "ADMIN") {
    throw new AuthError(403, "Access denied");
  }
}

async function withAnalytics<T>(
  actorId: string,
  range: AnalyticsRange,
  operation: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  validateRange(range);

  return prisma.$transaction(
    async tx => {
      await requireAnalyticsAdmin(tx, actorId);
      return operation(tx);
    },
    {
      isolationLevel: "RepeatableRead"
    }
  );
}

function emptyStatusCounts(): StatusCounts {
  return {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    cancelled: 0
  };
}

function addStatus(
  counts: StatusCounts,
  status: string,
  count: number
) {
  counts.total += count;

  switch (status) {
    case "PENDING":
      counts.pending += count;
      break;

    case "APPROVED":
      counts.approved += count;
      break;

    case "REJECTED":
      counts.rejected += count;
      break;

    case "CANCELLED":
      counts.cancelled += count;
      break;
  }
}

async function calculateRequests(
  tx: Prisma.TransactionClient,
  range: AnalyticsRange
): Promise<RequestMetrics> {
  const groups = await tx.request.groupBy({
    by: ["status"],
    where: dateWhere(range),
    _count: {
      _all: true
    }
  });

  const counts = emptyStatusCounts();

  for (const group of groups) {
    addStatus(counts, group.status, group._count._all);
  }

  const decided = counts.approved + counts.rejected;

  return {
    ...counts,
    decided,
    approvalRate: percentage(counts.approved, decided),
    rejectionRate: percentage(counts.rejected, decided)
  };
}

async function calculateApprovals(
  tx: Prisma.TransactionClient,
  range: AnalyticsRange
): Promise<ApprovalMetrics> {
  const groups = await tx.approval.groupBy({
    by: ["status"],
    where: dateWhere(range),
    _count: {
      _all: true
    }
  });

  const counts = emptyStatusCounts();

  for (const group of groups) {
    addStatus(counts, group.status, group._count._all);
  }

  const fromFilter = range.from
    ? Prisma.sql`
        AND "createdAt" >= (
          CAST(${range.from.toISOString()} AS timestamptz)
          AT TIME ZONE 'UTC'
        )
      `
    : Prisma.empty;

  const toFilter = range.to
    ? Prisma.sql`
        AND "createdAt" <= (
          CAST(${range.to.toISOString()} AS timestamptz)
          AT TIME ZONE 'UTC'
        )
      `
    : Prisma.empty;

  const durationRows = await tx.$queryRaw<
    {
      averageSeconds: number | null;
      sampleSize: number;
    }[]
  >(Prisma.sql`
    SELECT
      AVG(
        EXTRACT(EPOCH FROM ("decidedAt" - "createdAt"))
      )::double precision AS "averageSeconds",
      COUNT(*)::double precision AS "sampleSize"
    FROM "Approval"
    WHERE "status" IN ('APPROVED', 'REJECTED')
      AND "decidedAt" IS NOT NULL
      AND "decidedAt" >= "createdAt"
      ${fromFilter}
      ${toFilter}
  `);

  const duration = durationRows[0];

  const averageSeconds =
    duration?.averageSeconds ?? null;

  const decided = counts.approved + counts.rejected;

  return {
    ...counts,
    decided,
    approvalRate: percentage(counts.approved, decided),
    rejectionRate: percentage(counts.rejected, decided),

    averageProcessingSeconds:
      averageSeconds === null
        ? null
        : round(averageSeconds),

    averageProcessingHours:
      averageSeconds === null
        ? null
        : round(averageSeconds / 3600),

    durationSampleSize: duration?.sampleSize ?? 0
  };
}

async function calculateUsers(
  tx: Prisma.TransactionClient
): Promise<UserMetrics> {
  const groups = await tx.user.groupBy({
    by: ["role", "isActive"],
    _count: {
      _all: true
    }
  });

  const metrics: UserMetrics = {
    total: 0,
    active: 0,
    inactive: 0,
    activationRate: null,
    byRole: {
      ADMIN: 0,
      MANAGER: 0,
      EMPLOYEE: 0
    }
  };

  for (const group of groups) {
    const count = group._count._all;

    metrics.total += count;
    metrics.byRole[group.role] += count;

    if (group.isActive) {
      metrics.active += count;
    } else {
      metrics.inactive += count;
    }
  }

  metrics.activationRate = percentage(
    metrics.active,
    metrics.total
  );

  return metrics;
}

async function calculateWorkflows(
  tx: Prisma.TransactionClient
): Promise<WorkflowMetrics> {
  const groups = await tx.workflow.groupBy({
    by: ["isActive"],
    _count: {
      _all: true
    }
  });

  const metrics = {
    total: 0,
    active: 0,
    inactive: 0
  };

  for (const group of groups) {
    const count = group._count._all;

    metrics.total += count;

    if (group.isActive) {
      metrics.active += count;
    } else {
      metrics.inactive += count;
    }
  }

  return metrics;
}

async function calculateAudit(
  tx: Prisma.TransactionClient,
  range: AnalyticsRange
): Promise<AuditMetrics> {
  const groups = await tx.auditLog.groupBy({
    by: ["outcome"],
    where: dateWhere(range),
    _count: {
      _all: true
    }
  });

  const metrics = {
    total: 0,
    successful: 0,
    failed: 0
  };

  for (const group of groups) {
    const count = group._count._all;

    metrics.total += count;

    if (group.outcome === "SUCCESS") {
      metrics.successful += count;
    } else {
      metrics.failed += count;
    }
  }

  return metrics;
}

async function calculateNotifications(
  tx: Prisma.TransactionClient,
  range: AnalyticsRange
): Promise<NotificationMetrics> {
  const groups = await tx.notification.groupBy({
    by: ["isRead"],
    where: dateWhere(range),
    _count: {
      _all: true
    }
  });

  const metrics = {
    total: 0,
    read: 0,
    unread: 0
  };

  for (const group of groups) {
    const count = group._count._all;

    metrics.total += count;

    if (group.isRead) {
      metrics.read += count;
    } else {
      metrics.unread += count;
    }
  }

  return metrics;
}

export async function getRequestAnalytics(
  range: AnalyticsRange,
  actorId: string
): Promise<AnalyticsResult<RequestMetrics>> {
  return withAnalytics(actorId, range, async tx => ({
    period: getPeriod(range),
    metrics: await calculateRequests(tx, range)
  }));
}

export async function getApprovalAnalytics(
  range: AnalyticsRange,
  actorId: string
): Promise<AnalyticsResult<ApprovalMetrics>> {
  return withAnalytics(actorId, range, async tx => ({
    period: getPeriod(range),
    metrics: await calculateApprovals(tx, range)
  }));
}

export async function getDashboardAnalytics(
  range: AnalyticsRange,
  actorId: string
): Promise<DashboardAnalytics> {
  return withAnalytics(actorId, range, async tx => {
    const users = await calculateUsers(tx);
    const departments = await tx.department.count();
    const requestTypes = await tx.requestType.count();
    const requests = await calculateRequests(tx, range);
    const approvals = await calculateApprovals(tx, range);
    const workflows = await calculateWorkflows(tx);
    const audit = await calculateAudit(tx, range);
    const notifications = await calculateNotifications(tx, range);

    return {
      period: getPeriod(range),
      users,
      departments: {
        total: departments
      },
      requestTypes: {
        total: requestTypes
      },
      requests,
      approvals,
      workflows,
      audit,
      notifications
    };
  });
}

import type {
  DepartmentAnalyticsItem,
  DepartmentAnalyticsReport,
  WorkflowAnalyticsReport
} from "../types/analytics.types.js";

function summarizeRequests(
  counts: StatusCounts
): RequestMetrics {
  const decided = counts.approved + counts.rejected;

  return {
    ...counts,
    decided,
    approvalRate: percentage(counts.approved, decided),
    rejectionRate: percentage(counts.rejected, decided)
  };
}

export async function getDepartmentAnalytics(
  range: AnalyticsRange,
  actorId: string
): Promise<DepartmentAnalyticsReport> {
  return withAnalytics(actorId, range, async tx => {
    const departments = await tx.department.findMany({
      select: {
        id: true,
        name: true
      },
      orderBy: [
        { name: "asc" },
        { id: "asc" }
      ]
    });

    const userGroups = await tx.user.groupBy({
      by: ["departmentId", "isActive"],
      _count: {
        _all: true
      }
    });

    const fromFilter = range.from
      ? Prisma.sql`
          AND r."createdAt" >= (
            CAST(${range.from.toISOString()} AS timestamptz)
            AT TIME ZONE 'UTC'
          )
        `
      : Prisma.empty;

    const toFilter = range.to
      ? Prisma.sql`
          AND r."createdAt" <= (
            CAST(${range.to.toISOString()} AS timestamptz)
            AT TIME ZONE 'UTC'
          )
        `
      : Prisma.empty;

    const requestGroups = await tx.$queryRaw<
      {
        departmentId: string | null;
        status: string;
        count: number;
      }[]
    >(Prisma.sql`
      SELECT
        u."departmentId" AS "departmentId",
        r."status"::text AS "status",
        COUNT(*)::double precision AS "count"
      FROM "Request" r
      INNER JOIN "User" u
        ON r."userId" = u."id"
      WHERE TRUE
        ${fromFilter}
        ${toFilter}
      GROUP BY u."departmentId", r."status"
    `);

    const rows = new Map<
      string | null,
      DepartmentAnalyticsItem
    >();

    function createItem(
      id: string | null,
      name: string
    ): DepartmentAnalyticsItem {
      return {
        departmentId: id,
        departmentName: name,
        users: {
          total: 0,
          active: 0,
          inactive: 0
        },
        requests: summarizeRequests(
          emptyStatusCounts()
        )
      };
    }

    for (const department of departments) {
      rows.set(
        department.id,
        createItem(department.id, department.name)
      );
    }

    const unassigned = createItem(
      null,
      "Unassigned"
    );

    rows.set(null, unassigned);

    for (const group of userGroups) {
      const item = rows.get(group.departmentId);

      if (!item) {
        throw new Error("Department reference unavailable");
      }

      const count = group._count._all;

      item.users.total += count;

      if (group.isActive) {
        item.users.active += count;
      } else {
        item.users.inactive += count;
      }
    }

    for (const group of requestGroups) {
      const item = rows.get(group.departmentId);

      if (!item) {
        throw new Error("Department reference unavailable");
      }

      addStatus(
        item.requests,
        group.status,
        group.count
      );
    }

    for (const item of rows.values()) {
      item.requests = summarizeRequests({
        total: item.requests.total,
        pending: item.requests.pending,
        approved: item.requests.approved,
        rejected: item.requests.rejected,
        cancelled: item.requests.cancelled
      });
    }

    return {
      period: getPeriod(range),
      attribution: "currentDepartment",
      departments: departments.map(
        department => rows.get(department.id)!
      ),
      unassigned
    };
  });
}

export async function getWorkflowAnalytics(
  range: AnalyticsRange,
  actorId: string
): Promise<WorkflowAnalyticsReport> {
  return withAnalytics(actorId, range, async tx => {
    const workflows = await tx.workflow.findMany({
      select: {
        id: true,
        name: true,
        isActive: true,
        requestTypeId: true,
        requestType: {
          select: {
            name: true
          }
        },
        _count: {
          select: {
            steps: true
          }
        }
      },
      orderBy: [
        { name: "asc" },
        { id: "asc" }
      ]
    });

    const groups = await tx.request.groupBy({
      by: ["workflowId", "status"],
      where: dateWhere(range),
      _count: {
        _all: true
      }
    });

    const countsByWorkflow =
      new Map<string, StatusCounts>();

    for (const group of groups) {
      const counts =
        countsByWorkflow.get(group.workflowId) ??
        emptyStatusCounts();

      addStatus(
        counts,
        group.status,
        group._count._all
      );

      countsByWorkflow.set(
        group.workflowId,
        counts
      );
    }

    return {
      period: getPeriod(range),
      workflows: workflows.map(workflow => ({
        workflowId: workflow.id,
        workflowName: workflow.name,
        requestTypeId: workflow.requestTypeId,
        requestTypeName: workflow.requestType.name,
        isActive: workflow.isActive,
        stepCount: workflow._count.steps,
        requests: summarizeRequests(
          countsByWorkflow.get(workflow.id) ??
          emptyStatusCounts()
        )
      }))
    };
  });
}