import { logEvent } from "../utils/logger.js";
import type { Response } from "express";
import type { AuthRequest } from "../types/auth.types.js";

import { AuthError } from "../services/auth.service.js";
import * as workflowService from "../services/workflow.service.js";

import {
  workflowIdSchema,
  createWorkflowSchema,
  updateWorkflowSchema,
  updateWorkflowStatusSchema,
  workflowQuerySchema
} from "../validators/workflow.validator.js";

function requireAdmin(req: AuthRequest) {
  if (!req.user) {
    throw new AuthError(
      401,
      "Authentication required"
    );
  }

  if (req.user.role !== "ADMIN") {
    throw new AuthError(
      403,
      "Admin access required"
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

  logEvent("WORKFLOW_CONTROLLER_ERROR");

  return res.status(500).json({
    success: false,
    message: "Internal server error"
  });
}

export async function createWorkflow(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req).id;

    const result =
      createWorkflowSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: result.error.issues
      });
    }

    const workflow =
      await workflowService.createWorkflow(
        result.data,
        actorId
      );

    return res.status(201).json({
      success: true,
      message: "Workflow created successfully",
      data: workflow
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getWorkflows(
  req: AuthRequest,
  res: Response
) {
  try {
    requireAdmin(req);

    const result =
      workflowQuerySchema.safeParse(req.query);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid query parameters",
        errors: result.error.issues
      });
    }

    const data =
      await workflowService.getWorkflows(
        result.data
      );

    return res.status(200).json({
      success: true,
      message: "Workflows retrieved successfully",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getWorkflowById(
  req: AuthRequest,
  res: Response
) {
  try {
    requireAdmin(req);

    const id =
      workflowIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid workflow ID"
      });
    }

    const workflow =
      await workflowService.getWorkflowById(
        id.data
      );

    return res.status(200).json({
      success: true,
      message: "Workflow retrieved successfully",
      data: workflow
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function updateWorkflow(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req).id;

    const id =
      workflowIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid workflow ID"
      });
    }

    const result =
      updateWorkflowSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: result.error.issues
      });
    }

    const workflow =
      await workflowService.updateWorkflow(
        id.data,
        result.data,
        actorId
      );

    return res.status(200).json({
      success: true,
      message: "Workflow updated successfully",
      data: workflow
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function updateWorkflowStatus(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req).id;

    const id =
      workflowIdSchema.safeParse(req.params.id);

    if (!id.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid workflow ID"
      });
    }

    const result =
      updateWorkflowStatusSchema.safeParse(
        req.body
      );

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: result.error.issues
      });
    }

    const workflow =
      await workflowService.updateWorkflowStatus(
        id.data,
        result.data,
        actorId
      );

    return res.status(200).json({
      success: true,
      message: result.data.isActive
        ? "Workflow activated successfully"
        : "Workflow deactivated successfully",
      data: workflow
    });
  } catch (error) {
    return handleError(error, res);
  }
}
