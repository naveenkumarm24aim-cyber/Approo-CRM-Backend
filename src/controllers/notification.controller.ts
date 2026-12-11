import type { Response } from "express";
import type { AuthRequest } from "../types/auth.types.js";
import { AuthError } from "../services/auth.service.js";

import * as notificationService from "../services/notification.service.js";

import {
  notificationIdSchema,
  notificationQuerySchema
} from "../validators/notification.validator.js";

function handleError(error: unknown, res: Response) {
  if (error instanceof AuthError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message
    });
  }

  return res.status(500).json({
    success: false,
    message: "Internal server error"
  });
}

function validationError(
  res: Response,
  errors: unknown
) {
  return res.status(400).json({
    success: false,
    message: "Validation failed",
    errors
  });
}

function requireUser(req: AuthRequest) {
  if (!req.user) {
    throw new AuthError(401, "Unauthorized");
  }

  return req.user;
}

function getValidatedId(req: AuthRequest) {
  const result = notificationIdSchema.safeParse(
    req.params.id
  );

  if (!result.success) {
    throw new AuthError(400, "Invalid notification ID");
  }

  return result.data;
}

export async function getNotifications(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);

    const result = notificationQuerySchema.safeParse(
      req.query
    );

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const data =
      await notificationService.getNotifications(
        result.data,
        actor
      );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getNotificationById(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);
    const id = getValidatedId(req);

    const data =
      await notificationService.getNotificationById(
        id,
        actor
      );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getUnreadCount(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);

    const data =
      await notificationService.getUnreadCount(actor);

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function markNotificationAsRead(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);
    const id = getValidatedId(req);

    const data =
      await notificationService.markNotificationAsRead(
        id,
        actor
      );

    return res.status(200).json({
      success: true,
      message: "Notification marked as read",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function markAllNotificationsAsRead(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);

    const data =
      await notificationService.markAllNotificationsAsRead(
        actor
      );

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}