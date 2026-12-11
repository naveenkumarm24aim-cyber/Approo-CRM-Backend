import { z } from "zod";
import {
  pageQuerySchema,
  limitQuerySchema
} from "./pagination.validator.js";

export const departmentIdSchema = z.string().uuid();

export const createDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(100)
}).strict();

export const updateDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(100)
}).strict();

export const departmentQuerySchema = z.object({
  page: pageQuerySchema,
  limit: limitQuerySchema,
  search: z.string().trim().max(100).optional()
}).strict();
