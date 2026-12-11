import { Router } from "express";

import { authenticate } from "../middlewares/auth.middleware.js";

import {
  getAuditLogs,
  getAuditLogById
} from "../controllers/audit.controller.js";

const router = Router();

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

router.use(authenticate);

router.get("/", getAuditLogs);
router.get("/:id", getAuditLogById);

export default router;