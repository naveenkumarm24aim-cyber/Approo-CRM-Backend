import { logEvent } from "../utils/logger.js";
import type { ErrorRequestHandler } from "express";

interface RequestError {
  type?: unknown;
  status?: unknown;
}

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  next
) => {
  if (res.headersSent) {
    logEvent("UNHANDLED_REQUEST_ERROR");
    res.destroy();
    return;
  }

  const info: RequestError =
    typeof error === "object" && error !== null
      ? error as RequestError
      : {};

  let status = 500;
  let message = "Internal server error";

  if (
    info.type === "entity.parse.failed" &&
    info.status === 400
  ) {
    status = 400;
    message = "Malformed JSON request";
  } else if (
    info.type === "entity.too.large" &&
    info.status === 413
  ) {
    status = 413;
    message = "Request body too large";
  } else if (
    (
      info.type === "encoding.unsupported" ||
      info.type === "charset.unsupported"
    ) &&
    info.status === 415
  ) {
    status = 415;
    message = "Unsupported request encoding";
  } else if (
    (
      info.type === "request.aborted" ||
      info.type === "request.size.invalid"
    ) &&
    info.status === 400
  ) {
    status = 400;
    message = "Invalid request body";
  }

  if (status === 500) {
    logEvent("UNHANDLED_REQUEST_ERROR");
  }

  res.setHeader("Cache-Control", "no-store");

  res.status(status).json({
    success: false,
    message
  });
};