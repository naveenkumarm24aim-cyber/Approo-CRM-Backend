import { prisma } from "../config/database.js";
import { hashPassword } from "../utils/password.js";
import { AuthError } from "./auth.service.js";
import { createAuditLog } from "./audit.service.js";
import type { Prisma } from "../generated/prisma/client.js";

async function requireAuditAdmin(
  tx: Prisma.TransactionClient,
  actorId: string
) {
  const actor = await tx.user.findUnique({
    where: { id: actorId },
    select: {
      id: true,
      role: true,
      isActive: true
    }
  });

  if (!actor || !actor.isActive) {
    throw new AuthError(401, "Unauthorized");
  }

  if (actor.role !== "ADMIN") {
    throw new AuthError(403, "Access denied");
  }

  return actor;
}

import type {
  CreateUserInput,
  UpdateUserInput,
  UserQuery,
  UpdateRoleInput,
  UpdateStatusInput,
  AssignDepartmentInput
} from "../types/user.types.js";

const userFields = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  departmentId: true,
  department: {
    select: {
      id: true,
      name: true
    }
  },
  createdAt: true,
  updatedAt: true
} as const;

async function ensureUserExists(
  tx: Prisma.TransactionClient,
  id: string
) {
  const user = await tx.user.findUnique({
    where: { id }
  });

  if (!user) {
    throw new AuthError(404, "User not found");
  }

  return user;
}

async function ensureDepartmentExists(
  tx: Prisma.TransactionClient,
  id: string
) {
  const department = await tx.department.findUnique({
    where: { id }
  });

  if (!department) {
    throw new AuthError(404, "Department not found");
  }
}

function handleDuplicateEmail(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  ) {
    throw new AuthError(409, "Email already registered");
  }

  throw error;
}

export async function createUser(
  data: CreateUserInput,
  actorId: string
) {
  const password = await hashPassword(data.password);

  try {
    return await prisma.$transaction(async tx => {
      const actor = await requireAuditAdmin(tx, actorId);

      if (data.departmentId) {
        await ensureDepartmentExists(tx, data.departmentId);
      }

      const user = await tx.user.create({
        data: {
          name: data.name,
          email: data.email,
          password,
          role: data.role,
          departmentId: data.departmentId ?? null
        },
        select: userFields
      });

      await createAuditLog(tx, {
        userId: actor.id,
        actorRole: actor.role,
        action: "USER_CREATED",
        entity: "USER",
        entityId: user.id,
        outcome: "SUCCESS",
        details: {
          targetUserId: user.id,
          newRole: user.role,
          departmentId: user.departmentId,
          isActive: user.isActive
        }
      });

      return user;
    }, {
      isolationLevel: "Serializable"
    });
  } catch (error) {
    handleDuplicateEmail(error);
  }
}

export async function getUsers(query: UserQuery) {
  const skip = (query.page - 1) * query.limit;

  const where = {
    ...(query.role ? { role: query.role } : {}),

    ...(query.departmentId
      ? { departmentId: query.departmentId }
      : {}),

    ...(query.isActive !== undefined
      ? { isActive: query.isActive }
      : {}),

    ...(query.search
      ? {
          OR: [
            {
              name: {
                contains: query.search,
                mode: "insensitive" as const
              }
            },
            {
              email: {
                contains: query.search,
                mode: "insensitive" as const
              }
            }
          ]
        }
      : {})
  };

  const [users, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      skip,
      take: query.limit,
      orderBy: [
        { createdAt: "desc" },
        { id: "asc" }
      ],
      select: userFields
    }),

    prisma.user.count({ where })
  ]);

  return {
    users,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit)
    }
  };
}

export async function getUserById(id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: userFields
  });

  if (!user) {
    throw new AuthError(404, "User not found");
  }

  return user;
}

export async function updateUser(
  id: string,
  data: UpdateUserInput,
  actorId: string
) {
  try {
    return await prisma.$transaction(async tx => {
      const actor = await requireAuditAdmin(tx, actorId);

      await ensureUserExists(tx, id);

      const user = await tx.user.update({
        where: { id },
        data: {
          ...(data.name !== undefined
            ? { name: data.name }
            : {}),
          ...(data.email !== undefined
            ? { email: data.email }
            : {})
        },
        select: userFields
      });

      await createAuditLog(tx, {
        userId: actor.id,
        actorRole: actor.role,
        action: "USER_UPDATED",
        entity: "USER",
        entityId: user.id,
        outcome: "SUCCESS",
        details: {
          targetUserId: user.id
        }
      });

      return user;
    }, {
      isolationLevel: "Serializable"
    });
  } catch (error) {
    handleDuplicateEmail(error);
  }
}

export async function updateUserRole(
  id: string,
  data: UpdateRoleInput,
  actorId: string
) {
  if (id === actorId) {
    throw new AuthError(
      400,
      "You cannot change your own role"
    );
  }

  return prisma.$transaction(async tx => {
    const actor = await requireAuditAdmin(tx, actorId);
    const previous = await ensureUserExists(tx, id);

    if (
      previous.role === "ADMIN" &&
      previous.isActive &&
      data.role !== "ADMIN"
    ) {
      const adminCount = await tx.user.count({
        where: {
          role: "ADMIN",
          isActive: true
        }
      });

      if (adminCount <= 1) {
        throw new AuthError(
          400,
          "Cannot change the role of the last active admin"
        );
      }
    }

    const user = await tx.user.update({
      where: { id },
      data: {
        role: data.role,
        tokenVersion: { increment: 1 }
      },
      select: userFields
    });

    await createAuditLog(tx, {
      userId: actor.id,
      actorRole: actor.role,
      action: "USER_ROLE_CHANGED",
      entity: "USER",
      entityId: user.id,
      outcome: "SUCCESS",
      details: {
        targetUserId: user.id,
        previousRole: previous.role,
        newRole: user.role
      }
    });

    return user;
  }, {
    isolationLevel: "Serializable"
  });
}

export async function updateUserStatus(
  id: string,
  data: UpdateStatusInput,
  actorId: string
) {
  if (id === actorId && !data.isActive) {
    throw new AuthError(
      400,
      "You cannot deactivate your own account"
    );
  }

  return prisma.$transaction(async tx => {
    const actor = await requireAuditAdmin(tx, actorId);
    const previous = await ensureUserExists(tx, id);

    if (
      previous.role === "ADMIN" &&
      previous.isActive &&
      !data.isActive
    ) {
      const adminCount = await tx.user.count({
        where: {
          role: "ADMIN",
          isActive: true
        }
      });

      if (adminCount <= 1) {
        throw new AuthError(
          400,
          "Cannot deactivate the last active admin"
        );
      }
    }

    const user = await tx.user.update({
      where: { id },
      data: {
        isActive: data.isActive,
        tokenVersion: { increment: 1 }
      },
      select: userFields
    });

    await createAuditLog(tx, {
      userId: actor.id,
      actorRole: actor.role,
      action: "USER_STATUS_CHANGED",
      entity: "USER",
      entityId: user.id,
      outcome: "SUCCESS",
      details: {
        targetUserId: user.id,
        previousIsActive: previous.isActive,
        newIsActive: user.isActive
      }
    });

    return user;
  }, {
    isolationLevel: "Serializable"
  });
}

export async function assignDepartment(
  id: string,
  data: AssignDepartmentInput,
  actorId: string
) {
  return prisma.$transaction(async tx => {
    const actor = await requireAuditAdmin(tx, actorId);
    const previous = await ensureUserExists(tx, id);

    if (data.departmentId) {
      await ensureDepartmentExists(tx, data.departmentId);
    }

    const user = await tx.user.update({
      where: { id },
      data: {
        departmentId: data.departmentId
      },
      select: userFields
    });

    await createAuditLog(tx, {
      userId: actor.id,
      actorRole: actor.role,
      action: "USER_DEPARTMENT_CHANGED",
      entity: "USER",
      entityId: user.id,
      outcome: "SUCCESS",
      details: {
        targetUserId: user.id,
        previousDepartmentId: previous.departmentId,
        newDepartmentId: user.departmentId
      }
    });

    return user;
  }, {
    isolationLevel: "Serializable"
  });
}
