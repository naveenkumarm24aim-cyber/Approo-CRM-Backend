import { logEvent } from "../utils/logger.js";
import type { Response } from "express";
import type { AuthRequest } from "../types/auth.types.js";

import { AuthError } from "../services/auth.service.js";
import * as approvalService from "../services/approval.service.js";

import {
  approvalIdSchema,
  approveRequestSchema,
  rejectRequestSchema,
  approvalQuerySchema
} from "../validators/approval.validator.js";

function requireApprover(req: AuthRequest) {
  if (!req.user) {
    throw new AuthError(
      401,
      "Authentication required"
    );
  }

  if (
    req.user.role !== "ADMIN" &&
    req.user.role !== "MANAGER"
  ) {
    throw new AuthError(
      403,
      "Approval access denied"
    );
  }

  return req.user;
}

function handleError(
  error: unknown,
  res: Response
) {
  if (error instanceof AuthError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message
    });
  }

  logEvent("APPROVAL_CONTROLLER_ERROR");

  return res.status(500).json({
    success: false,
    message: "Internal server error"
  });
}

export async function getApprovals(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireApprover(req);

    const result =
      approvalQuerySchema.safeParse(req.query);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid query parameters",
        errors: result.error.issues
      });
    }

    const data =
      await approvalService.getApprovals(
        result.data,
        actor
      );

    return res.status(200).json({
      success: true,
      message: "Approvals retrieved successfully",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getApprovalById(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireApprover(req);

    const id =
      approvalIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid approval ID"
      });
    }

    const approval =
      await approvalService.getApprovalById(
        id.data,
        actor
      );

    return res.status(200).json({
      success: true,
      message: "Approval retrieved successfully",
      data: approval
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function approveRequest(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireApprover(req);

    const id =
      approvalIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid approval ID"
      });
    }

    const result =
      approveRequestSchema.safeParse(
        req.body === undefined ? {} : req.body
      );

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: result.error.issues
      });
    }

    const approval =
      await approvalService.approveRequest(
        id.data,
        result.data,
        actor
      );

    return res.status(200).json({
      success: true,
      message: "Request approved successfully",
      data: approval
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function rejectRequest(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireApprover(req);

    const id =
      approvalIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid approval ID"
      });
    }

    const result =
      rejectRequestSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: result.error.issues
      });
    }

    const approval =
      await approvalService.rejectRequest(
        id.data,
        result.data,
        actor
      );

    return res.status(200).json({
      success: true,
      message: "Request rejected successfully",
      data: approval
    });
  } catch (error) {
    return handleError(error, res);
  }
}
