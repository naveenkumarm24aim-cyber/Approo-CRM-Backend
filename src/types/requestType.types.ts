export interface CreateRequestTypeInput {
  name: string;
  description?: string | undefined;
}

export interface UpdateRequestTypeInput {
  name?: string | undefined;
  description?: string | null | undefined;
}

export interface RequestTypeQuery {
  page: number;
  limit: number;
  search?: string | undefined;
}
