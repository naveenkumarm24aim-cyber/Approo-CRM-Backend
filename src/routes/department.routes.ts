import { Router } from "express";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";

import {
  createDepartment,
  getDepartments,
  getDepartmentById,
  updateDepartment,
  deleteDepartment
} from "../controllers/department.controller.js";

const router = Router();

router.use(authenticate);
router.use(authorize("ADMIN"));

router.post("/", createDepartment);

router.get("/", getDepartments);

router.get("/:id", getDepartmentById);

router.patch("/:id", updateDepartment);

router.delete("/:id", deleteDepartment);

export default router;
