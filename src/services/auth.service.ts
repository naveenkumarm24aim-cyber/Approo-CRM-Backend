import { logEvent } from "../utils/logger.js";
import { env } from "../config/env.js";
import { prisma } from "../config/database.js";

import {
  hashPassword,
  comparePassword
} from "../utils/password.js";

import { generateToken } from "../utils/jwt.js";
import { createAuditLog } from "./audit.service.js";

export class AuthError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
  }
}

const publicUserFields = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true
} as const;

async function recordLoginFailure(
  targetUserId?: string
): Promise<void> {
  try {
    await createAuditLog(prisma, {
      userId: null,
      actorRole: null,
      action: "LOGIN_FAILED",
      entity: "AUTH",
      entityId: targetUserId ?? null,
      outcome: "FAILURE"
    });
  } catch {
    logEvent("LOGIN_AUDIT_WRITE_FAILED");
  }
}

export async function registerUser(data: {
  name: string;
  email: string;
  password: string;
}) {
  if (env.NODE_ENV === "production") {
    throw new AuthError(
      403,
      "Public registration is disabled. Contact your administrator."
    );
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: data.email }
  });

  if (existingUser) {
    throw new AuthError(409, "Email already registered");
  }

  const hashedPassword = await hashPassword(data.password);

  try {
    return await prisma.$transaction(async tx => {

      const user = await tx.user.create({
        data: {
          name: data.name,
          email: data.email,
          password: hashedPassword,
          role: "EMPLOYEE"
        },
        select: {
          ...publicUserFields,
          tokenVersion: true
        }
      });

      await createAuditLog(tx, {
        userId: user.id,
        actorRole: user.role,
        action: "USER_CREATED",
        entity: "USER",
        entityId: user.id,
        outcome: "SUCCESS"
      });

      return {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          isActive: user.isActive,
          createdAt: user.createdAt
        },
        token: generateToken(
          user.id,
          user.tokenVersion
        )
      };
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      throw new AuthError(
        409,
        "Email already registered"
      );
    }

    throw error;
  }
}

export async function loginUser(data: {
  email: string;
  password: string;
}) {
  const user = await prisma.user.findUnique({
    where: { email: data.email }
  });

  if (!user || !user.isActive) {
    await recordLoginFailure(user?.id);

    throw new AuthError(
      401,
      "Invalid credentials"
    );
  }

  const validPassword = await comparePassword(
    data.password,
    user.password
  );

  if (!validPassword) {
    await recordLoginFailure(user.id);

    throw new AuthError(
      401,
      "Invalid credentials"
    );
  }

  const token = generateToken(
    user.id,
    user.tokenVersion
  );

  await createAuditLog(prisma, {
    userId: user.id,
    actorRole: user.role,
    action: "LOGIN_SUCCESS",
    entity: "AUTH",
    entityId: user.id,
    outcome: "SUCCESS"
  });

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    },
    token
  };
}

export async function getProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: publicUserFields
  });

  if (!user || !user.isActive) {
    throw new AuthError(
      401,
      "User unavailable"
    );
  }

  return user;
}

export async function changePassword(
  userId: string,
  data: {
    currentPassword: string;
    newPassword: string;
  }
) {
  const user = await prisma.user.findUnique({
    where: { id: userId }
  });

  if (!user || !user.isActive) {
    throw new AuthError(
      401,
      "User unavailable"
    );
  }

  const validPassword = await comparePassword(
    data.currentPassword,
    user.password
  );

  if (!validPassword) {
    throw new AuthError(
      400,
      "Current password is incorrect"
    );
  }

  const newHashedPassword = await hashPassword(
    data.newPassword
  );

  return prisma.$transaction(async tx => {

    const result = await tx.user.updateMany({
      where: {
        id: userId,
        password: user.password,
        isActive: true
      },
      data: {
        password: newHashedPassword,
        tokenVersion: { increment: 1 }
      }
    });

    if (result.count !== 1) {
      throw new AuthError(
        409,
        "Account changed. Please try again"
      );
    }

    const actor = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        role: true
      }
    });

    await createAuditLog(tx, {
      userId: actor.id,
      actorRole: actor.role,
      action: "PASSWORD_CHANGED",
      entity: "USER",
      entityId: actor.id,
      outcome: "SUCCESS"
    });

    return {
      message: "Password changed successfully"
    };
  });
}