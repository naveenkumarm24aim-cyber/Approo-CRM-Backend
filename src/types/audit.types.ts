import type {
  AuditOutcome,
  Role,
  Prisma
} from "../generated/prisma/client.js";

export type { AuditOutcome };

export const AUDIT_ACTIONS = [
  "LOGIN_SUCCESS",
  "LOGIN_FAILED",
  "PASSWORD_CHANGED",
  "USER_CREATED",
  "USER_UPDATED",
  "USER_ROLE_CHANGED",
  "USER_STATUS_CHANGED",
  "USER_DEPARTMENT_CHANGED",
  "DEPARTMENT_CREATED",
  "DEPARTMENT_UPDATED",
  "DEPARTMENT_DELETED",
  "REQUEST_TYPE_CREATED",
  "REQUEST_TYPE_UPDATED",
  "REQUEST_CREATED",
  "REQUEST_UPDATED",
  "REQUEST_CANCELLED",
  "WORKFLOW_CREATED",
  "WORKFLOW_UPDATED",
  "WORKFLOW_STATUS_CHANGED",
  "APPROVAL_GRANTED",
  "APPROVAL_REJECTED"
] as const;

export type AuditAction =
  (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITIES = [
  "AUTH",
  "USER",
  "DEPARTMENT",
  "REQUEST_TYPE",
  "REQUEST",
  "WORKFLOW",
  "APPROVAL"
] as const;

export type AuditEntity =
  (typeof AUDIT_ENTITIES)[number];

export interface CreateAuditLogInput {
  userId?: string | null;
  actorRole?: Role | null;
  action: AuditAction;
  entity: AuditEntity;
  entityId?: string | null;
  outcome: AuditOutcome;
  details?: Prisma.InputJsonObject;
}

export interface AuditLogQuery {
  page: number;
  limit: number;
  userId?: string;
  actorRole?: Role;
  action?: AuditAction;
  entity?: AuditEntity;
  entityId?: string;
  outcome?: AuditOutcome;
  from?: Date;
  to?: Date;
}

export interface AuditLogResponse {
  id: string;
  userId: string | null;
  actorRole: Role | null;
  action: string;
  entity: string;
  entityId: string | null;
  outcome: AuditOutcome;
  details: Prisma.JsonValue;
  createdAt: Date;
}

export interface AuditPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AuditLogListResponse {
  auditLogs: AuditLogResponse[];
  pagination: AuditPagination;
}