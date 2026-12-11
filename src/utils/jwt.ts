import jwt from "jsonwebtoken";
import { z } from "zod";
import { authConfig } from "../config/auth.js";

const JWT_ISSUER = "approo-api";
const JWT_AUDIENCE = "approo-client";
const MAX_TOKEN_LENGTH = 4096;
const MAX_CLOCK_SKEW_SECONDS = 30;

const userIdSchema = z.string().uuid();

export function generateToken(
  userId: string,
  tokenVersion: number
): string {
  if (
    !userIdSchema.safeParse(userId).success ||
    !Number.isSafeInteger(tokenVersion) ||
    tokenVersion < 0
  ) {
    throw new Error("Invalid token identity");
  }

  return jwt.sign(
    {
      sub: userId,
      tokenVersion
    },
    authConfig.jwtSecret,
    {
      algorithm: "HS256",
      expiresIn: authConfig.jwtExpiresIn,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    }
  );
}

export function verifyToken(token: string): {
  userId: string;
  tokenVersion: number;
} {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > MAX_TOKEN_LENGTH
  ) {
    throw new Error("Invalid token");
  }

  const decoded = jwt.verify(
    token,
    authConfig.jwtSecret,
    {
      algorithms: ["HS256"],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    }
  );

  const now = Math.floor(Date.now() / 1000);

  if (
    typeof decoded === "string" ||
    typeof decoded.sub !== "string" ||
    !userIdSchema.safeParse(decoded.sub).success ||
    typeof decoded.tokenVersion !== "number" ||
    !Number.isSafeInteger(decoded.tokenVersion) ||
    decoded.tokenVersion < 0 ||
    decoded.iss !== JWT_ISSUER ||
    decoded.aud !== JWT_AUDIENCE ||
    typeof decoded.iat !== "number" ||
    !Number.isSafeInteger(decoded.iat) ||
    decoded.iat <= 0 ||
    decoded.iat > now + MAX_CLOCK_SKEW_SECONDS ||
    typeof decoded.exp !== "number" ||
    !Number.isSafeInteger(decoded.exp) ||
    decoded.exp <= now ||
    decoded.exp <= decoded.iat
  ) {
    throw new Error("Invalid token");
  }

  return {
    userId: decoded.sub,
    tokenVersion: decoded.tokenVersion
  };
}