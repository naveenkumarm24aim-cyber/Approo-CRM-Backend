import { prisma } from "../config/database.js";
import { AuthError } from "./auth.service.js";
import { createAuditLog } from "./audit.service.js";
import type { Prisma } from "../generated/prisma/client.js";

async function requireAuditAdmin(
  tx: Prisma.TransactionClient,
  actorId: string
) {
  const actor = await tx.user.findUnique({
    where: { id: actorId },
    select: { id: true, role: true, isActive: true }
  });

  if (!actor || !actor.isActive) {
    throw new AuthError(401, "Unauthorized");
  }

  if (actor.role !== "ADMIN") {
    throw new AuthError(403, "Access denied");
  }

  return actor;
}

import type {
  CreateWorkflowInput,
  UpdateWorkflowInput,
  UpdateWorkflowStatusInput,
  WorkflowQuery
} from "../types/workflow.types.js";

const workflowFields = {
  id: true,
  name: true,
  description: true,
  isActive: true,
  requestTypeId: true,
  createdAt: true,
  updatedAt: true,

  requestType: {
    select: {
      id: true,
      name: true,
      description: true
    }
  },

  steps: {
    orderBy: {
      stepOrder: "asc" as const
    },
    select: {
      id: true,
      stepOrder: true,
      approverRole: true,
      createdAt: true,
      updatedAt: true
    }
  },

  _count: {
    select: {
      requests: true
    }
  }
} as const;

function handleWorkflowError(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error
  ) {
    if (error.code === "P2025") {
      throw new AuthError(
        404,
        "Workflow not found"
      );
    }

    if (error.code === "P2002") {
      throw new AuthError(
        409,
        "Duplicate workflow configuration"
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

function validateSteps(
  steps: readonly { stepOrder: number; approverRole: string }[],
  statusCode = 400
) {
  if (steps.length < 1 || steps.length > 10) {
    throw new AuthError(
      statusCode,
      "Workflow must contain between 1 and 10 approval steps"
    );
  }

  const sortedSteps = [...steps].sort(
    (a, b) => a.stepOrder - b.stepOrder
  );

  const valid = sortedSteps.every(
    (step, index) =>
      step.stepOrder === index + 1 &&
      ["ADMIN", "MANAGER"].includes(step.approverRole)
  );

  if (!valid) {
    throw new AuthError(
      statusCode,
      "Approval steps must be consecutive and unique with valid approver roles"
    );
  }
}

export async function createWorkflow(
  data: CreateWorkflowInput,
  actorId: string
) {
  validateSteps(data.steps);

  try {
    return await prisma.$transaction(
      async tx => {
        const actor = await requireAuditAdmin(tx, actorId);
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

        const saved = await tx.workflow.create({
          data: {
            name: data.name,
            description: data.description ?? null,
            requestTypeId: data.requestTypeId,
            isActive: false,

            steps: {
              create: data.steps.map(step => ({
                stepOrder: step.stepOrder,
                approverRole: step.approverRole
              }))
            }
          },

          select: workflowFields
        });

        await createAuditLog(tx, {
          userId: actor.id,
          actorRole: actor.role,
          action: "WORKFLOW_CREATED",
          entity: "WORKFLOW",
          entityId: saved.id,
          outcome: "SUCCESS",
          details: {
            workflowId: saved.id,
            requestTypeId: saved.requestTypeId,
            stepCount: saved.steps.length,
            isActive: saved.isActive
          }
        });

        return saved;
      },
      {
        isolationLevel: "Serializable"
      }
    );
  } catch (error) {
    handleWorkflowError(error);
  }
}

export async function getWorkflows(
  query: WorkflowQuery
) {
  const skip = (query.page - 1) * query.limit;

  const where = {
    ...(query.requestTypeId
      ? { requestTypeId: query.requestTypeId }
      : {}),

    ...(query.isActive !== undefined
      ? { isActive: query.isActive }
      : {}),

    ...(query.search
      ? {
          OR: [
            {
              name: {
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

  const [workflows, total] =
    await prisma.$transaction([
      prisma.workflow.findMany({
        where,
        skip,
        take: query.limit,

        orderBy: [
          { createdAt: "desc" },
          { id: "asc" }
        ],

        select: workflowFields
      }),

      prisma.workflow.count({
        where
      })
    ]);

  return {
    workflows,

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

export async function getWorkflowById(
  id: string
) {
  const workflow =
    await prisma.workflow.findUnique({
      where: { id },
      select: workflowFields
    });

  if (!workflow) {
    throw new AuthError(
      404,
      "Workflow not found"
    );
  }

  return workflow;
}

export async function updateWorkflow(
  id: string,
  data: UpdateWorkflowInput,
  actorId: string
) {
  try {
    return await prisma.$transaction(
      async tx => {
        const actor = await requireAuditAdmin(tx, actorId);
        const workflow =
          await tx.workflow.findUnique({
            where: { id },

            select: {
              id: true,
              isActive: true,

              _count: {
                select: {
                  requests: true
                }
              }
            }
          });

        if (!workflow) {
          throw new AuthError(
            404,
            "Workflow not found"
          );
        }

        if (data.steps !== undefined) {
          validateSteps(data.steps);

          if (workflow.isActive) {
            throw new AuthError(
              409,
              "Deactivate workflow before modifying approval steps"
            );
          }

          if (workflow._count.requests > 0) {
            throw new AuthError(
              409,
              "Cannot modify steps of a workflow already used by requests"
            );
          }

          await tx.workflowStep.deleteMany({
            where: {
              workflowId: id
            }
          });

          await tx.workflowStep.createMany({
            data: data.steps.map(step => ({
              workflowId: id,
              stepOrder: step.stepOrder,
              approverRole: step.approverRole
            }))
          });
        }

        const saved = await tx.workflow.update({
          where: { id },

          data: {
            ...(data.name !== undefined
              ? { name: data.name }
              : {}),

            ...(data.description !== undefined
              ? { description: data.description }
              : {})
          },

          select: workflowFields
        });

        await createAuditLog(tx, {
          userId: actor.id,
          actorRole: actor.role,
          action: "WORKFLOW_UPDATED",
          entity: "WORKFLOW",
          entityId: saved.id,
          outcome: "SUCCESS",
          details: {
            workflowId: saved.id,
            requestTypeId: saved.requestTypeId,
            stepCount: saved.steps.length,
            isActive: saved.isActive
          }
        });

        return saved;
      },
      {
        isolationLevel: "Serializable"
      }
    );
  } catch (error) {
    handleWorkflowError(error);
  }
}

export async function updateWorkflowStatus(
  id: string,
  data: UpdateWorkflowStatusInput,
  actorId: string
) {
  try {
    return await prisma.$transaction(
      async tx => {
        const actor = await requireAuditAdmin(tx, actorId);
        const workflow =
          await tx.workflow.findUnique({
            where: { id },

            select: {
              id: true,
              requestTypeId: true,
              isActive: true,
              steps: true
            }
          });

        if (!workflow) {
          throw new AuthError(
            404,
            "Workflow not found"
          );
        }

        if (data.isActive) {
          validateSteps(workflow.steps, 409);

          const activeWorkflow =
            await tx.workflow.findFirst({
              where: {
                requestTypeId: workflow.requestTypeId,
                isActive: true,

                id: {
                  not: id
                }
              }
            });

          if (activeWorkflow) {
            throw new AuthError(
              409,
              "Another active workflow already exists for this request type"
            );
          }
        }

        const saved = await tx.workflow.update({
          where: { id },

          data: {
            isActive: data.isActive
          },

          select: workflowFields
        });

        await createAuditLog(tx, {
          userId: actor.id,
          actorRole: actor.role,
          action: "WORKFLOW_STATUS_CHANGED",
          entity: "WORKFLOW",
          entityId: saved.id,
          outcome: "SUCCESS",
          details: {
            workflowId: saved.id,
            requestTypeId: saved.requestTypeId,
            previousIsActive: workflow.isActive,
            newIsActive: saved.isActive,
            stepCount: saved.steps.length,
            isActive: saved.isActive
          }
        });

        return saved;
      },
      {
        isolationLevel: "Serializable"
      }
    );
  } catch (error) {
    handleWorkflowError(error);
  }
}
