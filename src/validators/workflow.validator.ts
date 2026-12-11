import { z } from "zod";
import {
  pageQuerySchema,
  limitQuerySchema
} from "./pagination.validator.js";

export const workflowIdSchema = z.string().uuid();

export const approverRoleSchema = z.enum([
  "ADMIN",
  "MANAGER"
]);

export const workflowStepSchema = z.object({
  stepOrder: z.number().int().min(1).max(10),
  approverRole: approverRoleSchema
}).strict();

export const workflowStepsSchema = z.array(
  workflowStepSchema
).min(
  1,
  "At least one approval step is required"
).max(
  10,
  "Maximum 10 approval steps are allowed"
).refine(
  steps => {
    const orders = steps.map(step => step.stepOrder).sort((a, b) => a - b);
    return orders.every((order, index) => order === index + 1);
  },
  "Approval steps must be consecutive and unique, starting from 1"
);

export const createWorkflowSchema = z.object({
  name: z.string().trim().min(3).max(150),
  description: z.string().trim().max(1000).optional(),
  requestTypeId: z.string().uuid(),
  steps: workflowStepsSchema
}).strict();

export const updateWorkflowSchema = z.object({
  name: z.string().trim().min(3).max(150).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  steps: workflowStepsSchema.optional()
}).strict().refine(
  data => Object.keys(data).length > 0,
  "At least one field is required"
);

export const updateWorkflowStatusSchema = z.object({
  isActive: z.boolean()
}).strict();

export const workflowQuerySchema = z.object({
  page: pageQuerySchema,
  limit: limitQuerySchema,
  search: z.string().trim().max(150).optional(),
  requestTypeId: z.string().uuid().optional(),
  isActive: z.enum(["true", "false"])
    .transform(value => value === "true")
    .optional()
}).strict();
