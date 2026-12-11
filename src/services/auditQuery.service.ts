import { prisma } from "../config/database.js";
import { AuthError } from "./auth.service.js";
import { sanitizeDetails } from "./audit.service.js";

import type { Prisma } from "../generated/prisma/client.js";

import type {
  AuditLogQuery,
  AuditLogResponse,
  AuditLogListResponse
} from "../types/audit.types.js";

async function requireAuditAdmin(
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

function safeResponse(
  log: AuditLogResponse
): AuditLogResponse {
  const details = log.details;

  if (
    details === null ||
    typeof details !== "object" ||
    Array.isArray(details)
  ) {
    return { ...log, details: null };
  }

  const safe: Record<
    string,
    string | number | boolean | null
  > = {};

  for (const [key, value] of Object.entries(details)) {
    if (
      value !== null &&
      typeof value !== "string" &&
      typeof value !== "number" &&
      typeof value !== "boolean"
    ) {
      continue;
    }

    try {
      sanitizeDetails({ [key]: value });
      safe[key] = value;
    } catch {
      // Exclude unsupported legacy metadata.
    }
  }

  return {
    ...log,
    details: safe
  };
}

export async function getAuditLogs(
  query: AuditLogQuery,
  actorId: string
): Promise<AuditLogListResponse> {
  return prisma.$transaction(
    async tx => {
      await requireAuditAdmin(tx, actorId);

      const where: Prisma.AuditLogWhereInput = {};

      if (query.userId !== undefined) {
        where.userId = query.userId;
      }

      if (query.actorRole !== undefined) {
        where.actorRole = query.actorRole;
      }

      if (query.action !== undefined) {
        where.action = query.action;
      }

      if (query.entity !== undefined) {
        where.entity = query.entity;
      }

      if (query.entityId !== undefined) {
        where.entityId = query.entityId;
      }

      if (query.outcome !== undefined) {
        where.outcome = query.outcome;
      }

      if (query.from || query.to) {
        where.createdAt = {
          ...(query.from ? { gte: query.from } : {}),
          ...(query.to ? { lte: query.to } : {})
        };
      }

      const auditLogs = await tx.auditLog.findMany({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: [
          { createdAt: "desc" },
          { id: "desc" }
        ]
      });

      const total = await tx.auditLog.count({
        where
      });

      return {
        auditLogs: auditLogs.map(safeResponse),
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit)
        }
      };
    },
    {
      isolationLevel: "RepeatableRead"
    }
  );
}

export async function getAuditLogById(
  id: string,
  actorId: string
): Promise<AuditLogResponse> {
  return prisma.$transaction(
    async tx => {
      await requireAuditAdmin(tx, actorId);

      const log = await tx.auditLog.findUnique({
        where: { id }
      });

      if (!log) {
        throw new AuthError(404, "Audit log not found");
      }

      return safeResponse(log);
    },
    {
      isolationLevel: "RepeatableRead"
    }
  );
}