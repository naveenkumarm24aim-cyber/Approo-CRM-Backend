import type { RequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

import {
  withRequestId,
  logHttpRequest
} from "../utils/logger.js";

export const requestLogging: RequestHandler = (
  req,
  res,
  next
) => {
  const requestId = randomUUID();

  const startedAt = performance.now();

  let logged = false;

  res.setHeader(
    "X-Request-ID",
    requestId
  );

  function complete(completed: boolean) {
    if (logged) {
      return;
    }

    logged = true;

    withRequestId(requestId, () => {
      logHttpRequest(
        req.method,
        completed ? res.statusCode : null,
        performance.now() - startedAt,
        completed
      );
    });
  }

  res.once("finish", () => {
    complete(true);
  });

  res.once("close", () => {
    complete(res.writableFinished);
  });

  withRequestId(requestId, () => next());
};