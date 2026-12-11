import { logEvent } from "../utils/logger.js";
import type { Response } from "express";
import type { AuthRequest } from "../types/auth.types.js";
import type { AnalyticsRange } from "../types/analytics.types.js";

import { AuthError } from "../services/auth.service.js";

import * as analyticsService from "../services/analytics.service.js";

import {
  analyticsQuerySchema
} from "../validators/analytics.validator.js";

function requireAdmin(req: AuthRequest) {
  if (!req.user) {
    throw new AuthError(401, "Unauthorized");
  }

  if (req.user.role !== "ADMIN") {
    throw new AuthError(403, "Access denied");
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

  logEvent("ANALYTICS_CONTROLLER_ERROR");

  return res.status(500).json({
    success: false,
    message: "Internal server error"
  });
}

function analyticsHandler<T>(
  service: (
    range: AnalyticsRange,
    actorId: string
  ) => Promise<T>
) {
  return async (
    req: AuthRequest,
    res: Response
  ) => {
    try {
      const actor = requireAdmin(req);

      const result = analyticsQuerySchema.safeParse(
        req.query
      );

      if (!result.success) {
        return res.status(400).json({
          success: false,
          message: "Invalid analytics query parameters",
          errors: result.error.issues
        });
      }

      const data = await service(
        result.data,
        actor.id
      );

      return res.status(200).json({
        success: true,
        message: "Analytics retrieved successfully",
        data
      });
    } catch (error) {
      return handleError(error, res);
    }
  };
}

export const getDashboardAnalytics =
  analyticsHandler(
    analyticsService.getDashboardAnalytics
  );

export const getRequestAnalytics =
  analyticsHandler(
    analyticsService.getRequestAnalytics
  );

export const getApprovalAnalytics =
  analyticsHandler(
    analyticsService.getApprovalAnalytics
  );

export const getDepartmentAnalytics =
  analyticsHandler(
    analyticsService.getDepartmentAnalytics
  );

export const getWorkflowAnalytics =
  analyticsHandler(
    analyticsService.getWorkflowAnalytics
  );