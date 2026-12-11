export interface AnalyticsRange {
  from?: Date;
  to?: Date;
}

export interface AnalyticsPeriod {
  from: Date | null;
  to: Date | null;
  basis: "createdAt";
}

export interface StatusCounts {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  cancelled: number;
}

export interface RequestMetrics extends StatusCounts {
  decided: number;
  approvalRate: number | null;
  rejectionRate: number | null;
}

export interface ApprovalMetrics extends StatusCounts {
  decided: number;
  approvalRate: number | null;
  rejectionRate: number | null;
  averageProcessingSeconds: number | null;
  averageProcessingHours: number | null;
  durationSampleSize: number;
}

export interface UserMetrics {
  total: number;
  active: number;
  inactive: number;
  activationRate: number | null;
  byRole: {
    ADMIN: number;
    MANAGER: number;
    EMPLOYEE: number;
  };
}

export interface WorkflowMetrics {
  total: number;
  active: number;
  inactive: number;
}

export interface AuditMetrics {
  total: number;
  successful: number;
  failed: number;
}

export interface NotificationMetrics {
  total: number;
  read: number;
  unread: number;
}

export interface AnalyticsResult<T> {
  period: AnalyticsPeriod;
  metrics: T;
}

export interface DashboardAnalytics {
  period: AnalyticsPeriod;
  users: UserMetrics;
  departments: {
    total: number;
  };
  requestTypes: {
    total: number;
  };
  requests: RequestMetrics;
  approvals: ApprovalMetrics;
  workflows: WorkflowMetrics;
  audit: AuditMetrics;
  notifications: NotificationMetrics;
}

export interface DepartmentAnalyticsItem {
  departmentId: string | null;
  departmentName: string;
  users: {
    total: number;
    active: number;
    inactive: number;
  };
  requests: RequestMetrics;
}

export interface DepartmentAnalyticsReport {
  period: AnalyticsPeriod;
  attribution: "currentDepartment";
  departments: DepartmentAnalyticsItem[];
  unassigned: DepartmentAnalyticsItem;
}

export interface WorkflowAnalyticsItem {
  workflowId: string;
  workflowName: string;
  requestTypeId: string;
  requestTypeName: string;
  isActive: boolean;
  stepCount: number;
  requests: RequestMetrics;
}

export interface WorkflowAnalyticsReport {
  period: AnalyticsPeriod;
  workflows: WorkflowAnalyticsItem[];
}