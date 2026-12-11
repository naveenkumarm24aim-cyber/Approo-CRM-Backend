import { z } from "zod";
import { emailSchema } from "./email.validator.js";
import {
  pageQuerySchema,
  limitQuerySchema
} from "./pagination.validator.js";

export const userRoleSchema = z.enum([
  "ADMIN",
  "MANAGER",
  "EMPLOYEE"
]);

export const userIdSchema = z.string().uuid();

export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: z.string().min(12).refine(
    value => Buffer.byteLength(value, "utf8") <= 72,
    "Password must not exceed 72 bytes"
  ),
  role: userRoleSchema.default("EMPLOYEE"),
  departmentId: z.string().uuid().optional()
}).strict();

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  email: emailSchema.optional()
}).strict().refine(
  data => Object.keys(data).length > 0,
  "At least one field is required"
);

export const updateRoleSchema = z.object({
  role: userRoleSchema
}).strict();

export const updateStatusSchema = z.object({
  isActive: z.boolean()
}).strict();

export const assignDepartmentSchema = z.object({
  departmentId: z.string().uuid().nullable()
}).strict();

export const userQuerySchema = z.object({
  page: pageQuerySchema,
  limit: limitQuerySchema,
  search: z.string().trim().max(100).optional(),
  role: userRoleSchema.optional(),
  departmentId: z.string().uuid().optional(),
  isActive: z.enum(["true", "false"])
    .transform(value => value === "true")
    .optional()
}).strict();
