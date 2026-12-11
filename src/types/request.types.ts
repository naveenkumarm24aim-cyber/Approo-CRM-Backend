export type RequestStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED";

export interface CreateRequestInput {
  title: string;
  description: string;
  requestTypeId: string;
}

export interface UpdateRequestInput {
  title?: string | undefined;
  description?: string | undefined;
}

export interface RequestQuery {
  page: number;
  limit: number;
  search?: string | undefined;
  status?: RequestStatus | undefined;
  requestTypeId?: string | undefined;
}
