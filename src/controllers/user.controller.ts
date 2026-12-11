import type { Response } from "express";
import type { AuthRequest } from "../types/auth.types.js";
import { AuthError } from "../services/auth.service.js";
import * as userService from "../services/user.service.js";

import {
  userIdSchema,
  createUserSchema,
  updateUserSchema,
  updateRoleSchema,
  updateStatusSchema,
  assignDepartmentSchema,
  userQuerySchema
} from "../validators/user.validator.js";

function handleError(error: unknown, res: Response) {
  if (error instanceof AuthError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message
    });
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error
  ) {
    if (error.code === "P2025") {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    if (error.code === "P2034") {
      return res.status(409).json({
        success: false,
        message: "Concurrent update detected. Please try again"
      });
    }

    if (error.code === "P2003") {
      return res.status(409).json({
        success: false,
        message: "Related record unavailable"
      });
    }
  }

  return res.status(500).json({
    success: false,
    message: "Internal server error"
  });
}

function validationError(res: Response, errors: unknown) {
  return res.status(400).json({
    success: false,
    message: "Validation failed",
    errors
  });
}

function requireAdmin(req: AuthRequest) {
  if (!req.user) {
    throw new AuthError(401, "Unauthorized");
  }

  if (req.user.role !== "ADMIN") {
    throw new AuthError(403, "Access denied");
  }

  return req.user.id;
}

function getValidatedId(req: AuthRequest) {
  const result = userIdSchema.safeParse(req.params.id);

  if (!result.success) {
    throw new AuthError(400, "Invalid user ID");
  }

  return result.data;
}

export async function createUser(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req);

    const result = createUserSchema.safeParse(req.body);

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const user = await userService.createUser(result.data, actorId);

    return res.status(201).json({
      success: true,
      message: "User created successfully",
      data: user
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getUsers(
  req: AuthRequest,
  res: Response
) {
  try {
    requireAdmin(req);

    const result = userQuerySchema.safeParse(req.query);

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const data = await userService.getUsers(result.data);

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getUserById(
  req: AuthRequest,
  res: Response
) {
  try {
    requireAdmin(req);

    const id = getValidatedId(req);

    const user = await userService.getUserById(id);

    return res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function updateUser(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req);

    const id = getValidatedId(req);

    const result = updateUserSchema.safeParse(req.body);

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const user = await userService.updateUser(
      id,
      result.data,
      actorId
    );

    return res.status(200).json({
      success: true,
      message: "User updated successfully",
      data: user
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function updateUserRole(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req);
    const id = getValidatedId(req);

    const result = updateRoleSchema.safeParse(req.body);

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const user = await userService.updateUserRole(
      id,
      result.data,
      actorId
    );

    return res.status(200).json({
      success: true,
      message: "User role updated successfully",
      data: user
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function updateUserStatus(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req);
    const id = getValidatedId(req);

    const result = updateStatusSchema.safeParse(req.body);

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const user = await userService.updateUserStatus(
      id,
      result.data,
      actorId
    );

    return res.status(200).json({
      success: true,
      message: "User status updated successfully",
      data: user
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function assignDepartment(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req);

    const id = getValidatedId(req);

    const result = assignDepartmentSchema.safeParse(
      req.body
    );

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const user = await userService.assignDepartment(
      id,
      result.data,
      actorId
    );

    return res.status(200).json({
      success: true,
      message: "Department assignment updated successfully",
      data: user
    });
  } catch (error) {
    return handleError(error, res);
  }
}
