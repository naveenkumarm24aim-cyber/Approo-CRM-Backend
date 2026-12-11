import { Router } from "express";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";

import {
  createRequestType,
  getRequestTypes,
  getRequestTypeById,
  updateRequestType
} from "../controllers/requestType.controller.js";

const router = Router();

router.use(authenticate);

router.post(
  "/",
  authorize("ADMIN"),
  createRequestType
);

router.get(
  "/",
  getRequestTypes
);

router.get(
  "/:id",
  getRequestTypeById
);

router.patch(
  "/:id",
  authorize("ADMIN"),
  updateRequestType
);

export default router;
