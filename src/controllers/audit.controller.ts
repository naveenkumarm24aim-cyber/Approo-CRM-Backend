import { logEvent } from "../utils/logger.js";
import type { Response } from "express";
import type { AuthRequest } from "../types/auth.types.js";

import { AuthError } from "../services/auth.service.js";
import * as auditService from "../services/auditQuery.service.js";

import {
  auditLogIdSchema,
  auditLogQuerySchema
} from "../validators/audit.validator.js";

function requireAdmin(req: AuthRequest) {
  if (!req.user) {
    throw new AuthError(401, "Unauthorized");
  }

  if (req.user.role !== "ADMIN") {
    throw new AuthError(403, "Access denied");
  }

  return req.user;
}

function handleError(error: unknown, res: Response) {
  if (error instanceof AuthError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message
    });
  }

  logEvent("AUDIT_CONTROLLER_ERROR");

  return res.status(500).json({
    success: false,
    message: "Internal server error"
  });
}

export async function getAuditLogs(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireAdmin(req);

    const result = auditLogQuerySchema.safeParse(
      req.query
    );

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid audit query parameters",
        errors: result.error.issues
      });
    }

    const data = await auditService.getAuditLogs(
      result.data,
      actor.id
    );

    return res.status(200).json({
      success: true,
      message: "Audit logs retrieved successfully",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getAuditLogById(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireAdmin(req);

    const result = auditLogIdSchema.safeParse(
      req.params.id
    );

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid audit log ID"
      });
    }

    const data = await auditService.getAuditLogById(
      result.data,
      actor.id
    );

    return res.status(200).json({
      success: true,
      message: "Audit log retrieved successfully",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}