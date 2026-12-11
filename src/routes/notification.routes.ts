import { Router } from "express";

import { authenticate } from "../middlewares/auth.middleware.js";

import {
  getNotifications,
  getNotificationById,
  getUnreadCount,
  markNotificationAsRead,
  markAllNotificationsAsRead
} from "../controllers/notification.controller.js";

const router = Router();

router.use(authenticate);

router.get("/", getNotifications);

router.get("/unread-count", getUnreadCount);

router.patch("/read-all", markAllNotificationsAsRead);

router.patch("/:id/read", markNotificationAsRead);

router.get("/:id", getNotificationById);

export default router;