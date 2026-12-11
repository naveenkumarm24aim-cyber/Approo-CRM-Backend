import { Router } from "express";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";

import * as approvalController
  from "../controllers/approval.controller.js";

const router = Router();

router.use(authenticate);
router.use(authorize("ADMIN", "MANAGER"));

router.get(
  "/",
  approvalController.getApprovals
);

router.get(
  "/:id",
  approvalController.getApprovalById
);

router.patch(
  "/:id/approve",
  approvalController.approveRequest
);

router.patch(
  "/:id/reject",
  approvalController.rejectRequest
);

export default router;
