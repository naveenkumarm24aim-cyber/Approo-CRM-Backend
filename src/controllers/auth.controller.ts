import type { Request, Response } from "express";
import {
  registerUser,
  loginUser,
  getProfile,
  AuthError
} from "../services/auth.service.js";
import {
  registerSchema,
  loginSchema
} from "../validators/auth.validator.js";
import type { AuthRequest } from "../types/auth.types.js";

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

export async function register(req: Request, res: Response) {
  try {
    const result = registerSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: result.error.issues
      });
    }

    const data = await registerUser(result.data);

    return res.status(201).json({
      success: true,
      message: "Registration successful",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function login(req: Request, res: Response) {
  try {
    const result = loginSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: result.error.issues
      });
    }

    const data = await loginUser(result.data);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function me(req: AuthRequest, res: Response) {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized"
      });
    }

    const user = await getProfile(req.user.id);

    return res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    return handleError(error, res);
  }
}

export async function updatePassword(
  req: AuthRequest,
  res: Response
) {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized"
      });
    }

    const { changePasswordSchema } = await import(
      "../validators/auth.validator.js"
    );

    const { changePassword } = await import(
      "../services/auth.service.js"
    );

    const result = changePasswordSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: result.error.issues
      });
    }

    const data = await changePassword(
      req.user.id,
      result.data
    );

    return res.status(200).json({
      success: true,
      message: data.message
    });

  } catch (error) {
    return handleError(error, res);
  }
}
