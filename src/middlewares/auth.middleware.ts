import type { Response, NextFunction } from "express";
import type { AuthRequest } from "../types/auth.types.js";
import { verifyToken } from "../utils/jwt.js";
import { prisma } from "../config/database.js";

export async function authenticate(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authentication token required"
    });
  }

  let payload: {
    userId: string;
    tokenVersion: number;
  };

  try {
    payload = verifyToken(authorization.slice(7));
  } catch {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token"
    });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: {
        id: true,
        email: true,
        role: true,
        isActive: true,
        tokenVersion: true
      }
    });

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: "User unavailable"
      });
    }

    if (user.tokenVersion !== payload.tokenVersion) {
      return res.status(401).json({
        success: false,
        message: "Session expired. Please login again"
      });
    }

    req.user = {
      id: user.id,
      email: user.email,
      role: user.role
    };

    next();
  } catch {
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
}
