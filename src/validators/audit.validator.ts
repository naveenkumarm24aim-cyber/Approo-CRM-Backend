import { z } from "zod";

import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES
} from "../types/audit.types.js";

import type {
  AuditLogQuery
} from "../types/audit.types.js";

const dateTimeSchema = z.string()
  .datetime({ offset: true })
  .transform(value => new Date(value))
  .refine(value => Number.isFinite(value.getTime()), {
    message: "Invalid date and time"
  });

export const auditLogIdSchema = z.string().uuid();

export const auditLogQuerySchema = z.object({
  page: z.string()
    .regex(/^[1-9]\d*$/)
    .default("1")
    .transform(Number)
    .refine(value => Number.isSafeInteger(value) &&
      value <= 1000000),

  limit: z.string()
    .regex(/^[1-9]\d*$/)
    .default("10")
    .transform(Number)
    .refine(value => Number.isSafeInteger(value) &&
      value <= 100),

  userId: z.string().uuid().optional(),

  actorRole: z.enum([
    "ADMIN",
    "MANAGER",
    "EMPLOYEE"
  ]).optional(),

  action: z.enum(AUDIT_ACTIONS).optional(),

  entity: z.enum(AUDIT_ENTITIES).optional(),

  entityId: z.string().uuid().optional(),

  outcome: z.enum([
    "SUCCESS",
    "FAILURE"
  ]).optional(),

  from: dateTimeSchema.optional(),
  to: dateTimeSchema.optional()
})
.strict()
.refine(
  query => !query.from ||
    !query.to ||
    query.from.getTime() <= query.to.getTime(),
  {
    message: "From date must not exceed to date",
    path: ["to"]
  }
)
.transform((query): AuditLogQuery => ({
  page: query.page,
  limit: query.limit,
  ...(query.userId ? { userId: query.userId } : {}),
  ...(query.actorRole ? { actorRole: query.actorRole } : {}),
  ...(query.action ? { action: query.action } : {}),
  ...(query.entity ? { entity: query.entity } : {}),
  ...(query.entityId ? { entityId: query.entityId } : {}),
  ...(query.outcome ? { outcome: query.outcome } : {}),
  ...(query.from ? { from: query.from } : {}),
  ...(query.to ? { to: query.to } : {})
}));