import { prisma } from "../config/database.js";
import { AuthError } from "./auth.service.js";
import { createNotification } from "./notification.service.js";
import { createAuditLog } from "./audit.service.js";

import type { AuthUser } from "../types/auth.types.js";

import type {
  ApprovalQuery,
  ApproveRequestInput,
  RejectRequestInput
} from "../types/approval.types.js";

const approvalFields = {
  id: true,
  requestId: true,
  approverId: true,
  workflowStepId: true,
  status: true,
  comment: true,
  decidedAt: true,
  createdAt: true,
  updatedAt: true,

  request: {
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      currentStep: true,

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
          name: true
        }
      },

      workflow: {
        select: {
          id: true,
          name: true
        }
      }
    }
  },

  approver: {
    select: {
      id: true,
      name: true,
      email: true,
      role: true
    }
  },

  workflowStep: {
    select: {
      id: true,
      stepOrder: true,
      approverRole: true
    }
  }
} as const;

async function loadApprovalForWrite(
  tx: Pick<
    typeof prisma,
    "approval" | "request" | "user" |
    "requestType" | "workflow" | "workflowStep"
  >,
  id: string
) {
  const {
    request,
    approver,
    workflowStep,
    ...scalarFields
  } = approvalFields;

  const row = await tx.approval.findUniqueOrThrow({
    where: { id },
    select: scalarFields
  });

  const {
    user,
    requestType,
    workflow,
    ...requestScalars
  } = request.select;

  const requestRow = await tx.request.findUniqueOrThrow({
    where: { id: row.requestId },
    select: {
      ...requestScalars,
      userId: true,
      requestTypeId: true,
      workflowId: true
    }
  });

  const {
    userId,
    requestTypeId,
    workflowId,
    ...safeRequest
  } = requestRow;

  const relatedUser = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: user.select
  });

  const relatedType = await tx.requestType.findUniqueOrThrow({
    where: { id: requestTypeId },
    select: requestType.select
  });

  const relatedWorkflow = await tx.workflow.findUniqueOrThrow({
    where: { id: workflowId },
    select: workflow.select
  });

  const relatedApprover = await tx.user.findUniqueOrThrow({
    where: { id: row.approverId },
    select: approver.select
  });

  const relatedStep = await tx.workflowStep.findUniqueOrThrow({
    where: { id: row.workflowStepId },
    select: workflowStep.select
  });

  return {
    ...row,
    request: {
      ...safeRequest,
      user: relatedUser,
      requestType: relatedType,
      workflow: relatedWorkflow
    },
    approver: relatedApprover,
    workflowStep: relatedStep
  };
}

function handleApprovalError(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error
  ) {
    if (error.code === "P2025") {
      throw new AuthError(
        404,
        "Approval not found"
      );
    }

    if (error.code === "P2002") {
      throw new AuthError(
        409,
        "Approval already exists"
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

function requireApprover(actor: AuthUser) {
  if (
    actor.role !== "ADMIN" &&
    actor.role !== "MANAGER"
  ) {
    throw new AuthError(
      403,
      "Approval access denied"
    );
  }
}

export async function getApprovals(
  query: ApprovalQuery,
  actor: AuthUser
) {
  requireApprover(actor);

  const skip = (query.page - 1) * query.limit;

  const where = {
    approverId: actor.id,

    ...(query.status
      ? { status: query.status }
      : {}),

    ...(query.requestId
      ? { requestId: query.requestId }
      : {}),

    ...(query.search
      ? {
          request: {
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
        }
      : {})
  };

  const [approvals, total] = await prisma.$transaction(
    async tx => {

      const {
        request,
        approver,
        workflowStep,
        ...scalarFields
      } = approvalFields;

      const rows = await tx.approval.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: [
          { createdAt: "desc" },
          { id: "asc" }
        ],
        select: scalarFields
      });

      const total = await tx.approval.count({ where });

      if (rows.length === 0) {
        return [[], total] as const;
      }

      const {
        user,
        requestType,
        workflow,
        ...requestScalars
      } = request.select;

      const requests = await tx.request.findMany({
        where: {
          id: {
            in: [...new Set(rows.map(row => row.requestId))]
          }
        },
        select: {
          ...requestScalars,
          userId: true,
          requestTypeId: true,
          workflowId: true
        }
      });

      const users = await tx.user.findMany({
        where: {
          id: {
            in: [
              ...new Set([
                ...requests.map(row => row.userId),
                ...rows.map(row => row.approverId)
              ])
            ]
          }
        },
        select: user.select
      });

      const types = await tx.requestType.findMany({
        where: {
          id: {
            in: [
              ...new Set(
                requests.map(row => row.requestTypeId)
              )
            ]
          }
        },
        select: requestType.select
      });

      const workflows = await tx.workflow.findMany({
        where: {
          id: {
            in: [
              ...new Set(
                requests.map(row => row.workflowId)
              )
            ]
          }
        },
        select: workflow.select
      });

      const steps = await tx.workflowStep.findMany({
        where: {
          id: {
            in: [
              ...new Set(
                rows.map(row => row.workflowStepId)
              )
            ]
          }
        },
        select: workflowStep.select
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

      const stepMap = new Map(
        steps.map(row => [row.id, row])
      );

      const requestMap = new Map(
        requests.map(row => {

          const {
            userId,
            requestTypeId,
            workflowId,
            ...safeRequest
          } = row;

          const relatedUser = userMap.get(userId);
          const relatedType = typeMap.get(requestTypeId);
          const relatedWorkflow = workflowMap.get(workflowId);

          if (
            !relatedUser ||
            !relatedType ||
            !relatedWorkflow
          ) {
            throw new Error("Approval request relation unavailable");
          }

          return [
            row.id,
            {
              ...safeRequest,
              user: relatedUser,
              requestType: relatedType,
              workflow: relatedWorkflow
            }
          ] as const;
        })
      );

      const approvals = rows.map(row => {

        const relatedRequest =
          requestMap.get(row.requestId);

        const relatedApprover =
          userMap.get(row.approverId);

        const relatedStep =
          stepMap.get(row.workflowStepId);

        if (
          !relatedRequest ||
          !relatedApprover ||
          !relatedStep
        ) {
          throw new Error("Approval relation unavailable");
        }

        return {
          ...row,
          request: relatedRequest,
          approver: relatedApprover,
          workflowStep: relatedStep
        };
      });

      return [approvals, total] as const;
    },
    {
      isolationLevel: "RepeatableRead"
    }
  );

  return {
    approvals,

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

export async function getApprovalById(
  id: string,
  actor: AuthUser
) {
  requireApprover(actor);

  const approval =
    await prisma.approval.findFirst({
      where: {
        id,
        approverId: actor.id
      },

      select: approvalFields
    });

  if (!approval) {
    throw new AuthError(
      404,
      "Approval not found"
    );
  }

  return approval;
}

async function processApproval(
  id: string,
  decision: "APPROVED" | "REJECTED",
  comment: string | undefined,
  actor: AuthUser
) {
  requireApprover(actor);

  if (
    decision === "REJECTED" &&
    (!comment || comment.trim().length < 5)
  ) {
    throw new AuthError(
      400,
      "A valid rejection reason is required"
    );
  }

  try {
    return await prisma.$transaction(
      async tx => {
        const approver =
          await tx.user.findUnique({
            where: {
              id: actor.id
            },

            select: {
              id: true,
              role: true,
              isActive: true
            }
          });

        if (
          !approver ||
          !approver.isActive ||
          approver.role !== actor.role
        ) {
          throw new AuthError(
            403,
            "Approver is no longer authorized"
          );
        }

        const assignedApproval = await tx.approval.findFirst({
          where: {
            id,
            approverId: actor.id
          }
        });

        if (!assignedApproval) {
          throw new AuthError(
            404,
            "Approval not found"
          );
        }

        const relatedRequest = await tx.request.findUniqueOrThrow({
          where: { id: assignedApproval.requestId }
        });

        const relatedStep = await tx.workflowStep.findUniqueOrThrow({
          where: { id: assignedApproval.workflowStepId }
        });

        const approval = {
          ...assignedApproval,
          request: relatedRequest,
          workflowStep: relatedStep
        };

        if (
          approval.request.userId === actor.id
        ) {
          throw new AuthError(
            403,
            "Self-approval is not allowed"
          );
        }

        if (
          approval.workflowStep.approverRole !==
          approver.role
        ) {
          throw new AuthError(
            403,
            "Approver role does not match workflow"
          );
        }

        if (approval.status !== "PENDING") {
          throw new AuthError(
            409,
            "Approval has already been processed"
          );
        }

        if (
          approval.request.status !== "PENDING"
        ) {
          throw new AuthError(
            409,
            "Request is no longer pending"
          );
        }

        if (
          approval.workflowStep.workflowId !==
          approval.request.workflowId ||
          approval.workflowStep.stepOrder !==
          approval.request.currentStep
        ) {
          throw new AuthError(
            409,
            "Invalid approval workflow step"
          );
        }

        const steps = await tx.workflowStep.findMany({
          where: {
            workflowId: approval.request.workflowId
          },
          orderBy: {
            stepOrder: "asc"
          }
        });

        if (
          steps.length < 1 ||
          steps.length > 10 ||
          steps.some(
            (step, index) =>
              step.stepOrder !== index + 1 ||
              !["ADMIN", "MANAGER"].includes(
                step.approverRole
              )
          ) ||
          steps[approval.request.currentStep - 1]?.id !==
            approval.workflowStepId
        ) {
          throw new AuthError(
            409,
            "Workflow steps are not configured correctly"
          );
        }

        const nextStep =
          decision === "APPROVED"
            ? steps[approval.request.currentStep]
            : undefined;

        let nextApproval:
          | {
              approverId: string;
              workflowStepId: string;
            }
          | undefined;

        if (nextStep) {
          const requester = await tx.user.findUnique({
            where: {
              id: approval.request.userId
            },
            select: {
              id: true,
              departmentId: true
            }
          });

          if (!requester) {
            throw new AuthError(
              409,
              "Requester is unavailable"
            );
          }

          if (
            nextStep.approverRole === "MANAGER" &&
            !requester.departmentId
          ) {
            throw new AuthError(
              409,
              "Requester must belong to a department"
            );
          }

          const nextApprover = await tx.user.findFirst({
            where: {
              id: {
                not: requester.id
              },
              role: nextStep.approverRole,
              isActive: true,

              ...(nextStep.approverRole === "MANAGER"
                ? {
                    departmentId: requester.departmentId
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

          if (!nextApprover) {
            throw new AuthError(
              409,
              "No eligible approver available for the next step"
            );
          }

          nextApproval = {
            approverId: nextApprover.id,
            workflowStepId: nextStep.id
          };
        }

        const decidedAt = new Date();

        const approvalUpdate =
          await tx.approval.updateMany({
            where: {
              id,
              approverId: actor.id,
              status: "PENDING"
            },
            data: {
              status: decision,
              comment: comment?.trim() ?? null,
              decidedAt
            }
          });

        if (approvalUpdate.count !== 1) {
          throw new AuthError(
            409,
            "Approval has already been processed"
          );
        }

        const requestUpdate =
          await tx.request.updateMany({
            where: {
              id: approval.requestId,
              status: "PENDING",
              currentStep: approval.request.currentStep
            },

            data: {
              status: nextApproval
                ? "PENDING"
                : decision,

              currentStep: nextApproval
                ? approval.request.currentStep + 1
                : approval.request.currentStep
            }
          });

        if (requestUpdate.count !== 1) {
          throw new AuthError(
            409,
            "Request status has changed"
          );
        }

        if (nextApproval) {
          await tx.approval.create({
            data: {
              requestId: approval.requestId,
              approverId: nextApproval.approverId,
              workflowStepId: nextApproval.workflowStepId,
              status: "PENDING"
            }
          });

          await createNotification(tx, {
            userId: nextApproval.approverId,
            requestId: approval.requestId,
            type: "APPROVAL_ASSIGNED",
            title: "New Approval Assigned",
            message: `Request "${approval.request.title}" requires your approval at level ${approval.request.currentStep + 1}.`
          });
        }

        if (decision === "REJECTED") {
          await createNotification(tx, {
            userId: approval.request.userId,
            requestId: approval.requestId,
            type: "REQUEST_REJECTED",
            title: "Request Rejected",
            message: `Your request "${approval.request.title}" was rejected at level ${approval.request.currentStep}.`
          });
        } else if (nextApproval) {
          await createNotification(tx, {
            userId: approval.request.userId,
            requestId: approval.requestId,
            type: "STEP_APPROVED",
            title: "Approval Level Completed",
            message: `Your request "${approval.request.title}" was approved at level ${approval.request.currentStep} and is awaiting approval at level ${approval.request.currentStep + 1}.`
          });
        } else {
          await createNotification(tx, {
            userId: approval.request.userId,
            requestId: approval.requestId,
            type: "REQUEST_APPROVED",
            title: "Request Fully Approved",
            message: `Your request "${approval.request.title}" has completed all required approval levels.`
          });
        }

        await createAuditLog(tx, {
          userId: approver.id,
          actorRole: approver.role,
          action: decision === "APPROVED"
            ? "APPROVAL_GRANTED"
            : "APPROVAL_REJECTED",
          entity: "APPROVAL",
          entityId: id,
          outcome: "SUCCESS",
          details: {
            approvalId: id,
            requestId: approval.requestId,
            workflowId: approval.request.workflowId,
            targetUserId: approval.request.userId,
            previousStatus: approval.status,
            newStatus: decision,
            status: nextApproval
              ? "PENDING"
              : decision,
            stepOrder: approval.workflowStep.stepOrder,
            currentStep: nextApproval
              ? approval.request.currentStep + 1
              : approval.request.currentStep,
            ...(nextApproval
              ? {
                  nextStep: approval.request.currentStep + 1
                }
              : {})
          }
        });

        return loadApprovalForWrite(tx, id);
      },
      {
        isolationLevel: "Serializable"
      }
    );
  } catch (error) {
    handleApprovalError(error);
  }
}

export async function approveRequest(
  id: string,
  data: ApproveRequestInput,
  actor: AuthUser
) {
  return processApproval(
    id,
    "APPROVED",
    data.comment,
    actor
  );
}

export async function rejectRequest(
  id: string,
  data: RejectRequestInput,
  actor: AuthUser
) {
  return processApproval(
    id,
    "REJECTED",
    data.comment,
    actor
  );
}
