import cors from "cors";
import type { RequestHandler } from "express";

export function createCorsMiddleware(
  origins: readonly string[]
): RequestHandler {
  const allowedOrigins = new Set(origins);

  const corsHandler = cors({
    origin: [...allowedOrigins],
    methods: [
      "GET",
      "HEAD",
      "POST",
      "PATCH",
      "DELETE",
      "OPTIONS"
    ],
    allowedHeaders: [
      "Content-Type",
      "Authorization"
    ],
    credentials: false,
    exposedHeaders: ["X-Request-ID"],
    maxAge: 600,
    optionsSuccessStatus: 204
  });

  return (req, res, next) => {
    res.vary("Origin");

    const origin = req.headers.origin;

    // Preserve non-browser API clients.
    if (origin === undefined) {
      next();
      return;
    }

    // Reject untrusted browser origins.
    if (!allowedOrigins.has(origin)) {
      res.setHeader("Cache-Control", "no-store");

      res.status(403).json({
        success: false,
        message: "Origin not allowed"
      });

      return;
    }

    corsHandler(req, res, next);
  };
}