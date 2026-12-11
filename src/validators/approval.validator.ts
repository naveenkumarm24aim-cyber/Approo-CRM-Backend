import { z } from "zod";
import {
  pageQuerySchema,
  limitQuerySchema
} from "./pagination.validator.js";

export const approvalIdSchema = z.string().uuid();

export const approvalStatusSchema = z.enum([
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED"
]);

export const approveRequestSchema = z.object({
  comment: z.string().trim().min(1).max(1000).optional()
}).strict();

export const rejectRequestSchema = z.object({
  comment: z.string().trim().min(5).max(1000)
}).strict();

export const approvalQuerySchema = z.object({
  page: pageQuerySchema,
  limit: limitQuerySchema,
  status: approvalStatusSchema.optional(),
  requestId: z.string().uuid().optional(),
  search: z.string().trim().max(150).optional()
}).strict();
