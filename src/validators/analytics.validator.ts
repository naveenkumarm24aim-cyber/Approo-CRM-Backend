import { z } from "zod";

import type {
  AnalyticsRange
} from "../types/analytics.types.js";

const dateTimeSchema = z.string()
  .datetime({ offset: true })
  .transform(value => new Date(value))
  .refine(value => Number.isFinite(value.getTime()), {
    message: "Invalid date and time"
  });

export const analyticsQuerySchema = z.object({
  from: dateTimeSchema.optional(),
  to: dateTimeSchema.optional()
})
.strict()
.refine(
  query => !query.from ||
    !query.to ||
    query.from.getTime() <= query.to.getTime(),
  {
    message: "From date must not exceed to date",
    path: ["to"]
  }
)
.transform((query): AnalyticsRange => ({
  ...(query.from ? { from: query.from } : {}),
  ...(query.to ? { to: query.to } : {})
}));