import { z } from "zod";

export const emailSchema = z.string()
  .trim()
  .max(254, "Email must not exceed 254 characters")
  .email()
  .toLowerCase()
  .refine(
    value => value.split("@")[0].length <= 64,
    "Email local part must not exceed 64 characters"
  );