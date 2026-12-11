import type { Response } from "express";
import type { AuthRequest } from "../types/auth.types.js";
import { AuthError } from "../services/auth.service.js";

import * as requestTypeService from "../services/requestType.service.js";

import {
  requestTypeIdSchema,
  createRequestTypeSchema,
  updateRequestTypeSchema,
  requestTypeQuerySchema
} from "../validators/requestType.validator.js";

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

function requireAdmin(req: AuthRequest) {
  const user = requireUser(req);

  if (user.role !== "ADMIN") {
    throw new AuthError(403, "Access denied");
  }

  return user;
}

function getValidatedId(req: AuthRequest) {
  const result = requestTypeIdSchema.safeParse(
    req.params.id
  );

  if (!result.success) {
    throw new AuthError(
      400,
      "Invalid request type ID"
    );
  }

  return result.data;
}

export async function createRequestType(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req).id;

    const result = createRequestTypeSchema.safeParse(
      req.body
    );

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const data =
      await requestTypeService.createRequestType(
        result.data,
        actorId
      );

    return res.status(201).json({
      success: true,
      message: "Request type created successfully",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getRequestTypes(
  req: AuthRequest,
  res: Response
) {
  try {
    requireUser(req);

    const result = requestTypeQuerySchema.safeParse(
      req.query
    );

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const data =
      await requestTypeService.getRequestTypes(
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

export async function getRequestTypeById(
  req: AuthRequest,
  res: Response
) {
  try {
    requireUser(req);

    const id = getValidatedId(req);

    const data =
      await requestTypeService.getRequestTypeById(id);

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function updateRequestType(
  req: AuthRequest,
  res: Response
) {
  try {
    const actorId = requireAdmin(req).id;

    const id = getValidatedId(req);

    const result = updateRequestTypeSchema.safeParse(
      req.body
    );

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const data =
      await requestTypeService.updateRequestType(
        id,
        result.data,
        actorId
      );

    return res.status(200).json({
      success: true,
      message: "Request type updated successfully",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}
