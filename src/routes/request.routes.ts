import { Router } from "express";

import { authenticate } from "../middlewares/auth.middleware.js";

import {
  createRequest,
  getRequests,
  getRequestById,
  updateRequest,
  cancelRequest
} from "../controllers/request.controller.js";

const router = Router();

router.use(authenticate);

router.post("/", createRequest);

router.get("/", getRequests);

router.get("/:id", getRequestById);

router.patch("/:id", updateRequest);

router.patch("/:id/cancel", cancelRequest);

export default router;
