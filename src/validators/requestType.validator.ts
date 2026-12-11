import { z } from "zod";
import {
  pageQuerySchema,
  limitQuerySchema
} from "./pagination.validator.js";

export const requestTypeIdSchema = z.string().uuid();

export const createRequestTypeSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(1000).optional()
}).strict();

export const updateRequestTypeSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(1000).nullable().optional()
}).strict().refine(
  data => Object.keys(data).length > 0,
  "At least one field is required"
);

export const requestTypeQuerySchema = z.object({
  page: pageQuerySchema,
  limit: limitQuerySchema,
  search: z.string().trim().max(100).optional()
}).strict();
