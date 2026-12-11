import { requestLogging } from "./middlewares/requestLogging.middleware.js";
import express from "express";
import { createSwaggerRouter } from "./docs/swagger.js";
import { createCorsMiddleware } from "./config/cors.js";
import { env } from "./config/env.js";
import { createSecurityHeaders } from "./config/security.js";
import { errorHandler } from "./middlewares/error.middleware.js";

import { apiLimiter } from "./middlewares/rateLimit.middleware.js";

import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import departmentRoutes from "./routes/department.routes.js";
import requestTypeRoutes from "./routes/requestType.routes.js";
import requestRoutes from "./routes/request.routes.js";
import workflowRoutes from "./routes/workflow.routes.js";
import approvalRoutes from "./routes/approval.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import auditRoutes from "./routes/audit.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";

const app = express();

app.use(requestLogging);

app.disable("x-powered-by");

app.use(createSecurityHeaders(env.NODE_ENV));

app.use("/api/v1", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.use("/api/v1", apiLimiter);
const allowedOrigins =
  env.NODE_ENV === "development"
    ? [...new Set([
        ...env.CORS_ALLOWED_ORIGINS,
        `http://localhost:${env.PORT}`,
        `http://127.0.0.1:${env.PORT}`
      ])]
    : env.CORS_ALLOWED_ORIGINS;

app.use(createCorsMiddleware(allowedOrigins));
app.use(express.json({ limit: "100kb" }));

if (env.NODE_ENV === "development") {
  app.use("/docs", createSwaggerRouter());
}

app.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Welcome to Approo API",
    version: "1.0.0"
  });
});

app.get("/api/v1/health", (_req, res) => {
  res.status(200).json({
    success: true,
    status: "healthy",
    timestamp: new Date().toISOString()
  });
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/departments", departmentRoutes);
app.use("/api/v1/request-types", requestTypeRoutes);
app.use("/api/v1/requests", requestRoutes);
app.use("/api/v1/workflows", workflowRoutes);
app.use("/api/v1/approvals", approvalRoutes);
app.use("/api/v1/notifications", notificationRoutes);
app.use("/api/v1/audit-logs", auditRoutes);
app.use("/api/v1/analytics", analyticsRoutes);

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found"
  });
});

app.use(errorHandler);

export default app;
