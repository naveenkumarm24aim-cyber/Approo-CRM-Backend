import { prisma } from "../config/database.js";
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
  CreateDepartmentInput,
  UpdateDepartmentInput,
  DepartmentQuery
} from "../types/department.types.js";

const departmentFields = {
  id: true,
  name: true,
  createdAt: true,
  updatedAt: true,
  _count: {
    select: {
      users: true
    }
  }
} as const;

function handleDepartmentError(error: unknown): never {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error
  ) {
    if (error.code === "P2002") {
      throw new AuthError(409, "Department already exists");
    }

    if (error.code === "P2025") {
      throw new AuthError(404, "Department not found");
    }

    if (error.code === "P2003") {
      throw new AuthError(409, "Department has associated records");
    }

    if (error.code === "P2034") {
      throw new AuthError(409, "Concurrent update detected. Please try again");
    }
  }

  throw error;
}

export async function createDepartment(
  data: CreateDepartmentInput,
  actorId: string
) {
  try {
    return await prisma.$transaction(async tx => {
      const actor = await requireAuditAdmin(tx, actorId);

      const department = await tx.department.create({
        data: {
          name: data.name
        },
        select: departmentFields
      });

      await createAuditLog(tx, {
        userId: actor.id,
        actorRole: actor.role,
        action: "DEPARTMENT_CREATED",
        entity: "DEPARTMENT",
        entityId: department.id,
        outcome: "SUCCESS",
        details: {
          departmentId: department.id
        }
      });

      return department;
    }, {
      isolationLevel: "Serializable"
    });
  } catch (error) {
    handleDepartmentError(error);
  }
}

export async function getDepartments(
  query: DepartmentQuery
) {
  const skip = (query.page - 1) * query.limit;

  const where = {
    ...(query.search
      ? {
          name: {
            contains: query.search,
            mode: "insensitive" as const
          }
        }
      : {})
  };

  const [departments, total] =
    await prisma.$transaction([
      prisma.department.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: [
          { name: "asc" },
          { id: "asc" }
        ],
        select: departmentFields
      }),

      prisma.department.count({ where })
    ]);

  return {
    departments,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit)
    }
  };
}

export async function getDepartmentById(id: string) {
  const department = await prisma.department.findUnique({
    where: { id },
    select: departmentFields
  });

  if (!department) {
    throw new AuthError(404, "Department not found");
  }

  return department;
}

export async function updateDepartment(
  id: string,
  data: UpdateDepartmentInput,
  actorId: string
) {
  try {
    return await prisma.$transaction(async tx => {
      const actor = await requireAuditAdmin(tx, actorId);

      const department = await tx.department.update({
        where: { id },
        data: {
          name: data.name
        },
        select: departmentFields
      });

      await createAuditLog(tx, {
        userId: actor.id,
        actorRole: actor.role,
        action: "DEPARTMENT_UPDATED",
        entity: "DEPARTMENT",
        entityId: department.id,
        outcome: "SUCCESS",
        details: {
          departmentId: department.id
        }
      });

      return department;
    }, {
      isolationLevel: "Serializable"
    });
  } catch (error) {
    handleDepartmentError(error);
  }
}

export async function deleteDepartment(
  id: string,
  actorId: string
) {
  try {
    return await prisma.$transaction(async tx => {
      const actor = await requireAuditAdmin(tx, actorId);

      const department = await tx.department.findUnique({
        where: { id },
        select: departmentFields
      });

      if (!department) {
        throw new AuthError(404, "Department not found");
      }

      if (department._count.users > 0) {
        throw new AuthError(
          409,
          "Cannot delete department with assigned users"
        );
      }

      await tx.department.delete({
        where: { id }
      });

      await createAuditLog(tx, {
        userId: actor.id,
        actorRole: actor.role,
        action: "DEPARTMENT_DELETED",
        entity: "DEPARTMENT",
        entityId: department.id,
        outcome: "SUCCESS",
        details: {
          departmentId: department.id
        }
      });

      return {
        message: "Department deleted successfully"
      };
    }, {
      isolationLevel: "Serializable"
    });
  } catch (error) {
    handleDepartmentError(error);
  }
}
