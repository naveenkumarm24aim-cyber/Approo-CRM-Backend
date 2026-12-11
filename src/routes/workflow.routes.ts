import { Router } from "express";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";

import * as workflowController
  from "../controllers/workflow.controller.js";

const router = Router();

router.use(authenticate);
router.use(authorize("ADMIN"));

router.post(
  "/",
  workflowController.createWorkflow
);

router.get(
  "/",
  workflowController.getWorkflows
);

router.get(
  "/:id",
  workflowController.getWorkflowById
);

router.patch(
  "/:id",
  workflowController.updateWorkflow
);

router.patch(
  "/:id/status",
  workflowController.updateWorkflowStatus
);

export default router;
