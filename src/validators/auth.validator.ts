import { z } from "zod";
import { emailSchema } from "./email.validator.js";

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: z.string()
    .min(12)
    .refine(
      value => Buffer.byteLength(value, "utf8") <= 72,
      "Password must not exceed 72 bytes"
    )
}).strict();

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).refine(
    value => Buffer.byteLength(value, "utf8") <= 72
  )
}).strict();

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).refine(
    value => Buffer.byteLength(value, "utf8") <= 72
  ),
  newPassword: z.string().min(12).refine(
    value => Buffer.byteLength(value, "utf8") <= 72
  )
}).strict().refine(
  data => data.currentPassword !== data.newPassword,
  {
    message: "New password must be different",
    path: ["newPassword"]
  }
);
