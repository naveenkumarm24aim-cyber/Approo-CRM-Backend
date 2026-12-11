import { z } from "zod";
import {
  pageQuerySchema,
  limitQuerySchema
} from "./pagination.validator.js";

export const requestIdSchema = z.string().uuid();

export const requestStatusSchema = z.enum([
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED"
]);

export const createRequestSchema = z.object({
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(10).max(5000),
  requestTypeId: z.string().uuid()
}).strict();

export const updateRequestSchema = z.object({
  title: z.string().trim().min(3).max(150).optional(),
  description: z.string().trim().min(10).max(5000).optional()
}).strict().refine(
  data => Object.keys(data).length > 0,
  "At least one field is required"
);

export const requestQuerySchema = z.object({
  page: pageQuerySchema,
  limit: limitQuerySchema,
  search: z.string().trim().max(150).optional(),
  status: requestStatusSchema.optional(),
  requestTypeId: z.string().uuid().optional()
}).strict();
