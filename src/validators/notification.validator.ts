import { z } from "zod";
import {
  pageQuerySchema,
  limitQuerySchema
} from "./pagination.validator.js";

import {
  NotificationType
} from "../generated/prisma/enums.js";

export const notificationTypeSchema =
  z.enum(NotificationType);

export const notificationIdSchema =
  z.string().uuid();

export const notificationQuerySchema = z.object({
  page: pageQuerySchema,

  limit: limitQuerySchema,

  isRead: z.enum(["true", "false"])
    .transform(value => value === "true")
    .optional(),

  type: notificationTypeSchema.optional(),

  requestId: z.string().uuid().optional()
}).strict();