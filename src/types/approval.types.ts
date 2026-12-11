export type ApprovalStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED";

export interface ApproveRequestInput {
  comment?: string | undefined;
}

export interface RejectRequestInput {
  comment: string;
}

export interface ApprovalQuery {
  page: number;
  limit: number;
  status?: ApprovalStatus | undefined;
  requestId?: string | undefined;
  search?: string | undefined;
}
