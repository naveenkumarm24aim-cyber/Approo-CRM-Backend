export type ApproverRole = "ADMIN" | "MANAGER";

export interface WorkflowStepInput {
  stepOrder: number;
  approverRole: ApproverRole;
}

export interface CreateWorkflowInput {
  name: string;
  description?: string | undefined;
  requestTypeId: string;
  steps: WorkflowStepInput[];
}

export interface UpdateWorkflowInput {
  name?: string | undefined;
  description?: string | null | undefined;
  steps?: WorkflowStepInput[] | undefined;
}

export interface UpdateWorkflowStatusInput {
  isActive: boolean;
}

export interface WorkflowQuery {
  page: number;
  limit: number;
  search?: string | undefined;
  requestTypeId?: string | undefined;
  isActive?: boolean | undefined;
}
