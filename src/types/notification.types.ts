import type {
  NotificationType
} from "../generated/prisma/enums.js";

export type { NotificationType };

export interface CreateNotificationInput {
  userId: string;
  requestId?: string;
  type: NotificationType;
  title: string;
  message: string;
}

export interface NotificationQuery {
  page: number;
  limit: number;
  isRead?: boolean;
  type?: NotificationType;
  requestId?: string;
}

export interface NotificationResponse {
  id: string;
  userId: string;
  requestId: string | null;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
}

export interface NotificationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface NotificationListResponse {
  notifications: NotificationResponse[];
  pagination: NotificationPagination;
}

export interface UnreadCountResponse {
  unreadCount: number;
}

export interface MarkAllAsReadResponse {
  updatedCount: number;
}