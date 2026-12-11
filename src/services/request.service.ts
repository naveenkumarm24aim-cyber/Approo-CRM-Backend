import { prisma } from "../config/database.js";
import { AuthError } from "./auth.service.js";
import { createNotification } from "./notification.service.js";
import { createAuditLog } from "./audit.service.js";

import type { AuthUser } from "../types/auth.types.js";

import type {
  CreateRequestInput,
  UpdateRequestInput,
  RequestQuery
} from "../types/request.types.js";

const requestFields = {
  id: true,
  title: true,
  description: true,
  status: true,
  userId: true,
  requestTypeId: true,
  workflowId: true,
  currentStep: true,
  createdAt: true,
  updatedAt: true,

  user: {
    select: {
      id: true,
      name: true,
      email: true,
      role: true
    }
  },

  requestType: {
    select: {
      id: true,
      name: true,
      description: true
    }
  },

  workflow: {
    select: {
      id: true,
      name: true,
      isActive: true
    }
  },

  _count: {
    select: {
      approvals: true
    }
  }
} as const;

async function loadRequestForWrite(
  tx: Pick<
    typeof prisma,
    "request" | "user" | "requestType" |
    "workflow" | "approval"
  >,
  id: string
) {
  const {
    user,
    requestType,
    workflow,
    _count,
    ...scalarFields
  } = requestFields;

  const row = await tx.request.findUniqueOrThrow({
    where: { id },
    select: scalarFields
  });

  const relatedUser = await tx.user.findUniqueOrThrow({
    where: { id: row.userId },
    select: user.select
  });

  const relatedType = await tx.requestType.findUniqueOrThrow({
    where: { id: row.requestTypeId },
    select: requestType.select
  });

  const relatedWorkflow = await tx.workflow.findUniqueOrThrow({
    where: { id: row.workflowId },
    select: workflow.select
  });

  const approvals = await tx.approval.count({
    where: { requestId: id }
  });

  return {
    ...row,
    user: relatedUser,
    requestType: relatedType,
    workflow: relatedWorkflow,
    _count: { approvals }
  };
}

function handleRequestError(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error
  ) {
    if (error.code === "P2025") {
      throw new AuthError(
        404,
        "Request not found"
      );
    }

    if (error.code === "P2003") {
      throw new AuthError(
        409,
        "Related record unavailable"
      );
    }

    if (error.code === "P2034") {
      throw new AuthError(
        409,
        "Concurrent update detected. Please try again"
      );
    }
  }

  throw error;
}

export async function createRequest(
  data: CreateRequestInput,
  actor: AuthUser
) {
  try {
    return await prisma.$transaction(
      async tx => {
        const requester = await tx.user.findUnique({
          where: {
            id: actor.id
          },
          select: {
            id: true,
            role: true,
            isActive: true,
            departmentId: true
          }
        });

        if (
          !requester ||
          !requester.isActive ||
          requester.role !== actor.role
        ) {
          throw new AuthError(
            403,
            "Requester is no longer authorized"
          );
        }

        const requestType =
          await tx.requestType.findUnique({
            where: {
              id: data.requestTypeId
            }
          });

        if (!requestType) {
          throw new AuthError(
            404,
            "Request type not found"
          );
        }

        const workflows =
          await tx.workflow.findMany({
            where: {
              requestTypeId: data.requestTypeId,
              isActive: true
            },
            take: 2,
            select: {
              id: true,
              steps: {
                orderBy: {
                  stepOrder: "asc"
                },
                select: {
                  id: true,
                  stepOrder: true,
                  approverRole: true
                }
              }
            }
          });

        const workflow = workflows[0];

        if (!workflow) {
          throw new AuthError(
            409,
            "No active workflow available for this request type"
          );
        }

        if (workflows.length > 1) {
          throw new AuthError(
            409,
            "Multiple active workflows configured"
          );
        }

        const step = workflow.steps[0];

        if (
          !step ||
          workflow.steps.length < 1 ||
          workflow.steps.length > 10 ||
          workflow.steps.some(
            (item, index) =>
              item.stepOrder !== index + 1 ||
              !["ADMIN", "MANAGER"].includes(
                item.approverRole
              )
          )
        ) {
          throw new AuthError(
            409,
            "Workflow steps are not configured correctly"
          );
        }

        if (
          step.approverRole === "MANAGER" &&
          !requester.departmentId
        ) {
          throw new AuthError(
            409,
            "Requester must belong to a department"
          );
        }

        const approver = await tx.user.findFirst({
          where: {
            id: {
              not: requester.id
            },
            role: step.approverRole,
            isActive: true,

            ...(step.approverRole === "MANAGER"
              ? {
                  departmentId:
                    requester.departmentId
                }
              : {})
          },

          orderBy: [
            { createdAt: "asc" },
            { id: "asc" }
          ],

          select: {
            id: true
          }
        });

        if (!approver) {
          throw new AuthError(
            409,
            "No eligible approver available"
          );
        }

        const request = await tx.request.create({
          data: {
            title: data.title,
            description: data.description,
            userId: requester.id,
            requestTypeId: data.requestTypeId,
            workflowId: workflow.id,
            status: "PENDING",
            currentStep: 1
          },

          select: {
            id: true
          }
        });

        await tx.approval.create({
          data: {
            requestId: request.id,
            approverId: approver.id,
            workflowStepId: step.id,
            status: "PENDING"
          }
        });

        await createNotification(tx, {
          userId: requester.id,
          requestId: request.id,
          type: "REQUEST_SUBMITTED",
          title: "Request Submitted Successfully",
          message: `Your request "${data.title}" has been submitted and is awaiting approval.`
        });

        await createNotification(tx, {
          userId: approver.id,
          requestId: request.id,
          type: "APPROVAL_ASSIGNED",
          title: "New Approval Assigned",
          message: `Request "${data.title}" requires your approval at level ${step.stepOrder}.`
        });

        await createAuditLog(tx, {
          userId: requester.id,
          actorRole: requester.role,
          action: "REQUEST_CREATED",
          entity: "REQUEST",
          entityId: request.id,
          outcome: "SUCCESS",
          details: {
            requestId: request.id,
            requestTypeId: data.requestTypeId,
            workflowId: workflow.id,
            status: "PENDING",
            currentStep: 1
          }
        });

        return loadRequestForWrite(tx, request.id);
      },
      {
        isolationLevel: "Serializable"
      }
    );
  } catch (error) {
    handleRequestError(error);
  }
}

export async function getRequests(
  query: RequestQuery,
  actor: AuthUser
) {
  const skip = (query.page - 1) * query.limit;

  const where = {
    ...(actor.role !== "ADMIN"
      ? { userId: actor.id }
      : {}),

    ...(query.status
      ? { status: query.status }
      : {}),

    ...(query.requestTypeId
      ? { requestTypeId: query.requestTypeId }
      : {}),

    ...(query.search
      ? {
          OR: [
            {
              title: {
                contains: query.search,
                mode: "insensitive" as const
              }
            },
            {
              description: {
                contains: query.search,
                mode: "insensitive" as const
              }
            }
          ]
        }
      : {})
  };

  const [requests, total] = await prisma.$transaction(
    async tx => {

      const {
        user,
        requestType,
        workflow,
        _count,
        ...scalarFields
      } = requestFields;

      const rows = await tx.request.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: [
          { createdAt: "desc" },
          { id: "asc" }
        ],
        select: scalarFields
      });

      const total = await tx.request.count({ where });

      if (rows.length === 0) {
        return [[], total] as const;
      }

      const users = await tx.user.findMany({
        where: {
          id: {
            in: [...new Set(rows.map(row => row.userId))]
          }
        },
        select: user.select
      });

      const types = await tx.requestType.findMany({
        where: {
          id: {
            in: [...new Set(rows.map(row => row.requestTypeId))]
          }
        },
        select: requestType.select
      });

      const workflows = await tx.workflow.findMany({
        where: {
          id: {
            in: [...new Set(rows.map(row => row.workflowId))]
          }
        },
        select: workflow.select
      });

      const counts = await tx.approval.groupBy({
        by: ["requestId"],
        where: {
          requestId: {
            in: rows.map(row => row.id)
          }
        },
        _count: {
          _all: true
        }
      });

      const userMap = new Map(
        users.map(row => [row.id, row])
      );

      const typeMap = new Map(
        types.map(row => [row.id, row])
      );

      const workflowMap = new Map(
        workflows.map(row => [row.id, row])
      );

      const countMap = new Map(
        counts.map(row => [
          row.requestId,
          row._count._all
        ])
      );

      const requests = rows.map(row => {

        const relatedUser = userMap.get(row.userId);
        const relatedType = typeMap.get(row.requestTypeId);
        const relatedWorkflow = workflowMap.get(row.workflowId);

        if (
          !relatedUser ||
          !relatedType ||
          !relatedWorkflow
        ) {
          throw new Error("Request relation unavailable");
        }

        return {
          ...row,
          user: relatedUser,
          requestType: relatedType,
          workflow: relatedWorkflow,
          _count: {
            approvals: countMap.get(row.id) ?? 0
          }
        };
      });

      return [requests, total] as const;
    },
    {
      isolationLevel: "RepeatableRead"
    }
  );

  return {
    requests,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(
        total / query.limit
      )
    }
  };
}

export async function getRequestById(
  id: string,
  actor: AuthUser
) {
  const request =
    await prisma.request.findFirst({
      where: {
        id,
        ...(actor.role !== "ADMIN"
          ? { userId: actor.id }
          : {})
      },
      select: requestFields
    });

  if (!request) {
    throw new AuthError(
      404,
      "Request not found"
    );
  }

  return request;
}

export async function updateRequest(
  id: string,
  data: UpdateRequestInput,
  actor: AuthUser
) {
  try {
    return await prisma.$transaction(
      async tx => {
        const request =
          await tx.request.findFirst({
            where: {
              id,
              userId: actor.id
            },
            select: {
              status: true,
              currentStep: true,
              _count: {
                select: {
                  approvals: true
                }
              }
            }
          });

        if (!request) {
          throw new AuthError(
            404,
            "Request not found"
          );
        }

        if (
          request.status !== "PENDING" ||
          request.currentStep !== 1 ||
          request._count.approvals > 0
        ) {
          throw new AuthError(
            409,
            "Request cannot be updated after approval processing begins"
          );
        }

        const requester = await tx.user.findUnique({
          where: { id: actor.id },
          select: {
            id: true,
            role: true,
            isActive: true
          }
        });

        if (
          !requester ||
          !requester.isActive ||
          requester.role !== actor.role
        ) {
          throw new AuthError(
            403,
            "Requester is no longer authorized"
          );
        }

        const updated = await tx.request.update({
          where: { id },
          data: {
            ...(data.title !== undefined
              ? { title: data.title }
              : {}),

            ...(data.description !== undefined
              ? { description: data.description }
              : {})
          },
          select: {
            id: true,
            requestTypeId: true,
            workflowId: true,
            status: true,
            currentStep: true
          }
        });

        await createAuditLog(tx, {
          userId: requester.id,
          actorRole: requester.role,
          action: "REQUEST_UPDATED",
          entity: "REQUEST",
          entityId: updated.id,
          outcome: "SUCCESS",
          details: {
            requestId: updated.id,
            requestTypeId: updated.requestTypeId,
            workflowId: updated.workflowId,
            status: updated.status,
            currentStep: updated.currentStep
          }
        });

        return loadRequestForWrite(tx, updated.id);
      },
      {
        isolationLevel: "Serializable"
      }
    );
  } catch (error) {
    handleRequestError(error);
  }
}

export async function cancelRequest(
  id: string,
  actor: AuthUser
) {
  try {
    return await prisma.$transaction(
      async tx => {
        const requester = await tx.user.findUnique({
          where: { id: actor.id },
          select: {
            isActive: true,
            role: true
          }
        });

        if (
          !requester ||
          !requester.isActive ||
          requester.role !== actor.role
        ) {
          throw new AuthError(
            403,
            "Requester is no longer authorized"
          );
        }

        const request = await tx.request.findFirst({
          where: {
            id,
            userId: actor.id
          },
          select: {
            title: true,
            status: true,
            currentStep: true,
            workflowId: true,
            approvals: {
              select: {
                approverId: true,
                id: true,
                status: true,
                decidedAt: true,
                workflowStep: {
                  select: {
                    workflowId: true,
                    stepOrder: true
                  }
                }
              }
            }
          }
        });

        if (!request) {
          throw new AuthError(
            404,
            "Request not found"
          );
        }

        if (
          request.status !== "PENDING" ||
          request.currentStep !== 1 ||
          request.approvals.length > 1 ||
          request.approvals.some(
            approval =>
              approval.status !== "PENDING" ||
              approval.decidedAt !== null ||
              approval.workflowStep.stepOrder !== 1 ||
              approval.workflowStep.workflowId !==
                request.workflowId
          )
        ) {
          throw new AuthError(
            409,
            "Request cannot be cancelled after an approval decision"
          );
        }

        const cancelledAt = new Date();

        const pendingApproval = request.approvals[0];

        if (pendingApproval) {
          const approvalUpdate =
            await tx.approval.updateMany({
              where: {
                id: pendingApproval.id,
                requestId: id,
                status: "PENDING",
                decidedAt: null
              },
              data: {
                status: "CANCELLED",
                decidedAt: cancelledAt
              }
            });

          if (approvalUpdate.count !== 1) {
            throw new AuthError(
              409,
              "Approval status has changed"
            );
          }
        }

        const requestUpdate =
          await tx.request.updateMany({
            where: {
              id,
              userId: actor.id,
              status: "PENDING",
              currentStep: 1
            },
            data: {
              status: "CANCELLED"
            }
          });

        if (requestUpdate.count !== 1) {
          throw new AuthError(
            409,
            "Request status has changed"
          );
        }

        if (pendingApproval) {
          await createNotification(tx, {
            userId: pendingApproval.approverId,
            requestId: id,
            type: "REQUEST_CANCELLED",
            title: "Request Cancelled",
            message: `Request "${request.title}" has been cancelled by the requester. No further approval is required.`
          });
        }

        await createAuditLog(tx, {
          userId: actor.id,
          actorRole: requester.role,
          action: "REQUEST_CANCELLED",
          entity: "REQUEST",
          entityId: id,
          outcome: "SUCCESS",
          details: {
            requestId: id,
            workflowId: request.workflowId,
            previousStatus: request.status,
            newStatus: "CANCELLED",
            currentStep: request.currentStep,
            ...(pendingApproval
              ? { approvalId: pendingApproval.id }
              : {})
          }
        });

        return loadRequestForWrite(tx, id);
      },
      {
        isolationLevel: "Serializable"
      }
    );
  } catch (error) {
    handleRequestError(error);
  }
}
