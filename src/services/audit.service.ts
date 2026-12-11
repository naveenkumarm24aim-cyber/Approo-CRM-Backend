import type { Prisma } from "../generated/prisma/client.js";

import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES
} from "../types/audit.types.js";

import type {
  CreateAuditLogInput,
  AuditLogResponse
} from "../types/audit.types.js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ID_FIELDS = new Set([
  "requestId",
  "approvalId",
  "workflowId",
  "requestTypeId",
  "departmentId",
  "previousDepartmentId",
  "newDepartmentId",
  "targetUserId"
]);

const ROLE_FIELDS = new Set([
  "previousRole",
  "newRole"
]);

const STATUS_FIELDS = new Set([
  "previousStatus",
  "newStatus",
  "status"
]);

const NUMBER_FIELDS = new Set([
  "currentStep",
  "stepOrder",
  "nextStep",
  "stepCount"
]);

const BOOLEAN_FIELDS = new Set([
  "isActive",
  "previousIsActive",
  "newIsActive"
]);

export function sanitizeDetails(
  details?: Prisma.InputJsonObject
): Prisma.InputJsonObject | undefined {
  if (!details) {
    return undefined;
  }

  const safe: Record<
    string,
    string | number | boolean | null
  > = {};

  for (const [key, value] of Object.entries(details)) {
    if (
      ID_FIELDS.has(key) &&
      (
        value === null ||
        (typeof value === "string" &&
          UUID_PATTERN.test(value))
      )
    ) {
      safe[key] = value;
    }
    else if (
      ROLE_FIELDS.has(key) &&
      typeof value === "string" &&
      ["ADMIN", "MANAGER", "EMPLOYEE"].includes(value)
    ) {
      safe[key] = value;
    }
    else if (
      STATUS_FIELDS.has(key) &&
      typeof value === "string" &&
      ["PENDING", "APPROVED", "REJECTED", "CANCELLED"]
        .includes(value)
    ) {
      safe[key] = value;
    }
    else if (
      NUMBER_FIELDS.has(key) &&
      typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= 0
    ) {
      safe[key] = value;
    }
    else if (
      BOOLEAN_FIELDS.has(key) &&
      typeof value === "boolean"
    ) {
      safe[key] = value;
    }
    else {
      throw new Error("Unsupported audit detail field.");
    }
  }

  return safe;
}

export async function createAuditLog(
  tx: Prisma.TransactionClient,
  input: CreateAuditLogInput
): Promise<AuditLogResponse> {

  if (!AUDIT_ACTIONS.includes(input.action)) {
    throw new Error("Invalid audit action.");
  }

  if (!AUDIT_ENTITIES.includes(input.entity)) {
    throw new Error("Invalid audit entity.");
  }

  if (
    input.outcome !== "SUCCESS" &&
    input.outcome !== "FAILURE"
  ) {
    throw new Error("Invalid audit outcome.");
  }

  if (
    input.userId != null &&
    !UUID_PATTERN.test(input.userId)
  ) {
    throw new Error("Invalid audit user ID.");
  }

  if (
    input.entityId != null &&
    !UUID_PATTERN.test(input.entityId)
  ) {
    throw new Error("Invalid audit entity ID.");
  }

  if (!input.userId && input.actorRole != null) {
    throw new Error("Actor role requires a user ID.");
  }

  const details = sanitizeDetails(input.details);

  return tx.auditLog.create({
    data: {
      userId: input.userId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      outcome: input.outcome,
      ...(details !== undefined ? { details } : {})
    }
  });
}