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
    select: {
      id: true,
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

  return actor;
}

import type {
  CreateRequestTypeInput,
  UpdateRequestTypeInput,
  RequestTypeQuery
} from "../types/requestType.types.js";

const requestTypeFields = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: {
      requests: true,
      workflows: true
    }
  }
} as const;

function handleRequestTypeError(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error
  ) {
    if (error.code === "P2002") {
      throw new AuthError(
        409,
        "Request type already exists"
      );
    }

    if (error.code === "P2025") {
      throw new AuthError(
        404,
        "Request type not found"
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

export async function createRequestType(
  data: CreateRequestTypeInput,
  actorId: string
) {
  try {
    return await prisma.$transaction(
      async tx => {
        const actor = await requireAuditAdmin(tx, actorId);

        const saved = await tx.requestType.create({
          data: {
            name: data.name,
            description: data.description ?? null
          },
          select: requestTypeFields
        });

        await createAuditLog(tx, {
          userId: actor.id,
          actorRole: actor.role,
          action: "REQUEST_TYPE_CREATED",
          entity: "REQUEST_TYPE",
          entityId: saved.id,
          outcome: "SUCCESS",
          details: {
            requestTypeId: saved.id
          }
        });

        return saved;
      },
      {
        isolationLevel: "Serializable"
      }
    );
  } catch (error) {
    handleRequestTypeError(error);
  }
}

export async function getRequestTypes(
  query: RequestTypeQuery
) {
  const skip = (query.page - 1) * query.limit;

  const where = {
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

  const [requestTypes, total] =
    await prisma.$transaction([
      prisma.requestType.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: [
          { name: "asc" },
          { id: "asc" }
        ],
        select: requestTypeFields
      }),

      prisma.requestType.count({
        where
      })
    ]);

  return {
    requestTypes,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit)
    }
  };
}

export async function getRequestTypeById(
  id: string
) {
  const requestType =
    await prisma.requestType.findUnique({
      where: { id },
      select: requestTypeFields
    });

  if (!requestType) {
    throw new AuthError(
      404,
      "Request type not found"
    );
  }

  return requestType;
}

export async function updateRequestType(
  id: string,
  data: UpdateRequestTypeInput,
  actorId: string
) {
  try {
    return await prisma.$transaction(
      async tx => {
        const actor = await requireAuditAdmin(tx, actorId);

        const saved = await tx.requestType.update({
          where: { id },
          data: {
            ...(data.name !== undefined
              ? { name: data.name }
              : {}),

            ...(data.description !== undefined
              ? { description: data.description }
              : {})
          },
          select: requestTypeFields
        });

        await createAuditLog(tx, {
          userId: actor.id,
          actorRole: actor.role,
          action: "REQUEST_TYPE_UPDATED",
          entity: "REQUEST_TYPE",
          entityId: saved.id,
          outcome: "SUCCESS",
          details: {
            requestTypeId: saved.id
          }
        });

        return saved;
      },
      {
        isolationLevel: "Serializable"
      }
    );
  } catch (error) {
    handleRequestTypeError(error);
  }
}
