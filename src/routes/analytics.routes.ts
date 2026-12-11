import { Router } from "express";

import {
  authenticate
} from "../middlewares/auth.middleware.js";

import {
  getDashboardAnalytics,
  getRequestAnalytics,
  getApprovalAnalytics,
  getDepartmentAnalytics,
  getWorkflowAnalytics
} from "../controllers/analytics.controller.js";

const router = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.use(authenticate);

router.get("/dashboard", getDashboardAnalytics);

router.get("/requests", getRequestAnalytics);

router.get("/approvals", getApprovalAnalytics);

router.get("/departments", getDepartmentAnalytics);

router.get("/workflows", getWorkflowAnalytics);

export default router;