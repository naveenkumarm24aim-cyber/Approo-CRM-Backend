import { z } from "zod";

export const pageQuerySchema = z.string()
  .regex(/^[1-9]\d*$/)
  .default("1")
  .transform(Number)
  .refine(
    value =>
      Number.isSafeInteger(value) &&
      value >= 1 &&
      value <= 1000000,
    "Page must be between 1 and 1000000"
  );

export const limitQuerySchema = z.string()
  .regex(/^[1-9]\d*$/)
  .default("10")
  .transform(Number)
  .refine(
    value =>
      Number.isSafeInteger(value) &&
      value >= 1 &&
      value <= 100,
    "Limit must be between 1 and 100"
  );