import type { Response } from "express";
import type { AuthRequest } from "../types/auth.types.js";
import { AuthError } from "../services/auth.service.js";

import * as departmentService from "../services/department.service.js";

import {
  departmentIdSchema,
  createDepartmentSchema,
  updateDepartmentSchema,
  departmentQuerySchema
} from "../validators/department.validator.js";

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

function requireAdmin(req: AuthRequest) {
  if (!req.user) {
    throw new AuthError(
      401,
      "Unauthorized"
    );
  }

  if (req.user.role !== "ADMIN") {
    throw new AuthError(
      403,
      "Access denied"
    );
  }

  return req.user.id;
}

function getValidatedId(req: AuthRequest) {
  const result = departmentIdSchema.safeParse(
    req.params.id
  );

  if (!result.success) {
    throw new AuthError(
      400,
      "Invalid department ID"
    );
  }

  return result.data;
}

export async function createDepartment(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req);

    const result = createDepartmentSchema.safeParse(
      req.body
    );

    if (!result.success) {
      return validationError(
        res,
        result.error.issues
      );
    }

    const department =
      await departmentService.createDepartment(
        result.data,
        actorId
      );

    return res.status(201).json({
      success: true,
      message: "Department created successfully",
      data: department
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getDepartments(
  req: AuthRequest,
  res: Response
) {
  try {
    requireAdmin(req);

    const result = departmentQuerySchema.safeParse(
      req.query
    );

    if (!result.success) {
      return validationError(
        res,
        result.error.issues
      );
    }

    const data =
      await departmentService.getDepartments(
        result.data
      );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getDepartmentById(
  req: AuthRequest,
  res: Response
) {
  try {
    requireAdmin(req);

    const id = getValidatedId(req);

    const department =
      await departmentService.getDepartmentById(id);

    return res.status(200).json({
      success: true,
      data: department
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function updateDepartment(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req);

    const id = getValidatedId(req);

    const result = updateDepartmentSchema.safeParse(
      req.body
    );

    if (!result.success) {
      return validationError(
        res,
        result.error.issues
      );
    }

    const department =
      await departmentService.updateDepartment(
        id,
        result.data,
        actorId
      );

    return res.status(200).json({
      success: true,
      message: "Department updated successfully",
      data: department
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function deleteDepartment(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req);

    const id = getValidatedId(req);

    const data =
      await departmentService.deleteDepartment(id, actorId);

    return res.status(200).json({
      success: true,
      message: data.message
    });
  } catch (error) {
    return handleError(error, res);
  }
}
