import type { Response } from "express";
import type { AuthRequest } from "../types/auth.types.js";
import { AuthError } from "../services/auth.service.js";

import * as requestService from "../services/request.service.js";

import {
  requestIdSchema,
  createRequestSchema,
  updateRequestSchema,
  requestQuerySchema
} from "../validators/request.validator.js";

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
  const result = requestIdSchema.safeParse(
    req.params.id
  );

  if (!result.success) {
    throw new AuthError(400, "Invalid request ID");
  }

  return result.data;
}

export async function createRequest(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);

    const result = createRequestSchema.safeParse(
      req.body
    );

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const data = await requestService.createRequest(
      result.data,
      actor
    );

    return res.status(201).json({
      success: true,
      message: "Request submitted successfully",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function getRequests(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);

    const result = requestQuerySchema.safeParse(
      req.query
    );

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const data = await requestService.getRequests(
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

export async function getRequestById(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);
    const id = getValidatedId(req);

    const data =
      await requestService.getRequestById(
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

export async function updateRequest(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);
    const id = getValidatedId(req);

    const result = updateRequestSchema.safeParse(
      req.body
    );

    if (!result.success) {
      return validationError(res, result.error.issues);
    }

    const data = await requestService.updateRequest(
      id,
      result.data,
      actor
    );

    return res.status(200).json({
      success: true,
      message: "Request updated successfully",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function cancelRequest(
  req: AuthRequest,
  res: Response
) {
  try {
    const actor = requireUser(req);
    const id = getValidatedId(req);

    const data = await requestService.cancelRequest(
      id,
      actor
    );

    return res.status(200).json({
      success: true,
      message: "Request cancelled successfully",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}
