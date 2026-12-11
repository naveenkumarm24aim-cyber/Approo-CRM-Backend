export interface CreateDepartmentInput {
  name: string;
}

export interface UpdateDepartmentInput {
  name: string;
}

export interface DepartmentQuery {
  page: number;
  limit: number;
  search?: string | undefined;
}
