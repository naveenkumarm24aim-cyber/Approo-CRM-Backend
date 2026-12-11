import { Router } from "express";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";

import {
  createUser,
  getUsers,
  getUserById,
  updateUser,
  updateUserRole,
  updateUserStatus,
  assignDepartment
} from "../controllers/user.controller.js";

const router = Router();

router.use(authenticate);
router.use(authorize("ADMIN"));

router.post("/", createUser);

router.get("/", getUsers);

router.get("/:id", getUserById);

router.patch("/:id", updateUser);

router.patch("/:id/role", updateUserRole);

router.patch("/:id/status", updateUserStatus);

router.patch("/:id/department", assignDepartment);

export default router;
