import { AsyncLocalStorage } from "node:async_hooks";

const requestContext = new AsyncLocalStorage<string>();

const REQUEST_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const EVENT_LEVELS = {
  DATABASE_CONNECTED: "info",
  SERVER_SHUTDOWN_STARTED: "info",
  SERVER_SHUTDOWN_COMPLETED: "info",
  SERVER_SHUTDOWN_FAILED: "error",
  SERVER_STARTUP_FAILED: "error",
  ANALYTICS_CONTROLLER_ERROR: "error",
  APPROVAL_CONTROLLER_ERROR: "error",
  AUDIT_CONTROLLER_ERROR: "error",
  WORKFLOW_CONTROLLER_ERROR: "error",
  UNHANDLED_REQUEST_ERROR: "error",
  LOGIN_AUDIT_WRITE_FAILED: "error"
} as const;

const HTTP_METHODS = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "CONNECT",
  "TRACE"
]);

export type LogEvent = keyof typeof EVENT_LEVELS;

export function withRequestId<T>(
  requestId: string,
  callback: () => T
): T {
  if (
    typeof requestId !== "string" ||
    requestId.length !== 36 ||
    !REQUEST_ID_PATTERN.test(requestId)
  ) {
    throw new Error("Invalid request context");
  }

  return requestContext.run(
    requestId,
    callback
  );
}

function writeEntry(
  level: "info" | "error",
  event: string,
  metadata: Record<string, string | number | null> = {}
): void {
  const requestId = requestContext.getStore();

  const entry = JSON.stringify({
    timestamp: new Date().toISOString(),
    service: "approo-api",
    level,
    event,
    ...(requestId ? { requestId } : {}),
    ...metadata
  });

  if (level === "error") {
    console.error(entry);
  } else {
    console.log(entry);
  }
}

export function logEvent(event: LogEvent): void {
  if (
    typeof event !== "string" ||
    !Object.hasOwn(EVENT_LEVELS, event)
  ) {
    return;
  }

  writeEntry(
    EVENT_LEVELS[event],
    event
  );
}

export function logHttpRequest(
  method: string,
  statusCode: number | null,
  durationMs: number,
  completed: boolean
): void {
  if (
    !requestContext.getStore() ||
    !Number.isFinite(durationMs) ||
    durationMs < 0 ||
    typeof completed !== "boolean"
  ) {
    return;
  }

  if (
    completed &&
    (
      statusCode === null ||
      !Number.isInteger(statusCode) ||
      statusCode < 100 ||
      statusCode > 599
    )
  ) {
    return;
  }

  const safeMethod =
    HTTP_METHODS.has(method)
      ? method
      : "OTHER";

  const safeStatus =
    completed ? statusCode : null;

  const level =
    !completed ||
    (safeStatus !== null && safeStatus >= 500)
      ? "error"
      : "info";

  writeEntry(
    level,
    completed
      ? "HTTP_REQUEST_COMPLETED"
      : "HTTP_REQUEST_ABORTED",
    {
      method: safeMethod,
      statusCode: safeStatus,
      durationMs: Math.round(durationMs)
    }
  );
}