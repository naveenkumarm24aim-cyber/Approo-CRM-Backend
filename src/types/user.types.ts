import type { UserRole } from "./auth.types.js";

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  departmentId?: string | undefined;
}

export interface UpdateUserInput {
  name?: string | undefined;
  email?: string | undefined;
}

export interface UserQuery {
  page: number;
  limit: number;
  search?: string | undefined;
  role?: UserRole | undefined;
  departmentId?: string | undefined;
  isActive?: boolean | undefined;
}

export interface UpdateRoleInput {
  role: UserRole;
}

export interface UpdateStatusInput {
  isActive: boolean;
}

export interface AssignDepartmentInput {
  departmentId: string | null;
}
