import type { MarkAllAsReadResponse } from "../types/notification.types.js";
import { prisma } from "../config/database.js";
import { AuthError } from "./auth.service.js";

import type { AuthUser } from "../types/auth.types.js";

import type {
  NotificationQuery,
  NotificationListResponse,
  UnreadCountResponse
} from "../types/notification.types.js";

import type {
  Prisma
} from "../generated/prisma/client.js";

import type {
  CreateNotificationInput,
  NotificationResponse
} from "../types/notification.types.js";

export async function createNotification(
  tx: Prisma.TransactionClient,
  input: CreateNotificationInput
): Promise<NotificationResponse> {
  return tx.notification.create({
    data: {
      userId: input.userId,
      requestId: input.requestId ?? null,
      type: input.type,
      title: input.title,
      message: input.message,
      isRead: false,
      readAt: null
    }
  });
}

export async function createNotifications(
  tx: Prisma.TransactionClient,
  inputs: CreateNotificationInput[]
): Promise<number> {
  if (inputs.length === 0) {
    return 0;
  }

  const result = await tx.notification.createMany({
    data: inputs.map(input => ({
      userId: input.userId,
      requestId: input.requestId ?? null,
      type: input.type,
      title: input.title,
      message: input.message,
      isRead: false,
      readAt: null
    }))
  });

  return result.count;
}

export async function getNotifications(
  query: NotificationQuery,
  actor: AuthUser
): Promise<NotificationListResponse> {
  const skip = (query.page - 1) * query.limit;

  const where: Prisma.NotificationWhereInput = {
    userId: actor.id,

    ...(query.isRead !== undefined
      ? { isRead: query.isRead }
      : {}),

    ...(query.type !== undefined
      ? { type: query.type }
      : {}),

    ...(query.requestId !== undefined
      ? { requestId: query.requestId }
      : {})
  };

  const [notifications, total] =
    await prisma.$transaction(
      [
        prisma.notification.findMany({
          where,
          skip,
          take: query.limit,
          orderBy: [
            { createdAt: "desc" },
            { id: "desc" }
          ]
        }),

        prisma.notification.count({
          where
        })
      ],
      {
        isolationLevel: "RepeatableRead"
      }
    );

  return {
    notifications,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit)
    }
  };
}

export async function getNotificationById(
  id: string,
  actor: AuthUser
): Promise<NotificationResponse> {
  const notification =
    await prisma.notification.findFirst({
      where: {
        id,
        userId: actor.id
      }
    });

  if (!notification) {
    throw new AuthError(
      404,
      "Notification not found"
    );
  }

  return notification;
}

export async function getUnreadCount(
  actor: AuthUser
): Promise<UnreadCountResponse> {
  const unreadCount =
    await prisma.notification.count({
      where: {
        userId: actor.id,
        isRead: false
      }
    });

  return {
    unreadCount
  };
}

export async function markNotificationAsRead(
  id: string,
  actor: AuthUser
): Promise<NotificationResponse> {
  return prisma.$transaction(
    async tx => {
      await tx.notification.updateMany({
        where: {
          id,
          userId: actor.id,
          isRead: false
        },
        data: {
          isRead: true,
          readAt: new Date()
        }
      });

      const notification =
        await tx.notification.findFirst({
          where: {
            id,
            userId: actor.id
          }
        });

      if (!notification) {
        throw new AuthError(
          404,
          "Notification not found"
        );
      }

      return notification;
    },
    {
      isolationLevel: "ReadCommitted"
    }
  );
}

export async function markAllNotificationsAsRead(
  actor: AuthUser
): Promise<MarkAllAsReadResponse> {
  const result =
    await prisma.notification.updateMany({
      where: {
        userId: actor.id,
        isRead: false
      },
      data: {
        isRead: true,
        readAt: new Date()
      }
    });

  return {
    updatedCount: result.count
  };
}