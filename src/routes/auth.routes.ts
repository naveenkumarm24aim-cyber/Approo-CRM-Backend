import { env } from "../config/env.js";
import { Router } from "express";
import {
  register,
  login,
  me,
  updatePassword
} from "../controllers/auth.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";
import { authorize } from "../middlewares/role.middleware.js";
import {
  loginLimiter,
  registerLimiter,
  passwordChangeLimiter
} from "../middlewares/rateLimit.middleware.js";

const router = Router();

router.post(
  "/register",
  registerLimiter,
  (_req, res, next) => {
    if (env.NODE_ENV === "production") {
      return res.status(403).json({
        success: false,
        message: "Public registration is disabled. Contact your administrator."
      });
    }

    next();
  },
  register
);
router.post("/login", loginLimiter, login);
router.get("/me", authenticate, me);

router.patch(
  "/change-password",
  passwordChangeLimiter,
  authenticate,
  updatePassword
);

router.get(
  "/admin",
  authenticate,
  authorize("ADMIN"),
  (_req, res) => {
    res.status(200).json({
      success: true,
      message: "Admin access granted"
    });
  }
);

router.get(
  "/manager",
  authenticate,
  authorize("ADMIN", "MANAGER"),
  (_req, res) => {
    res.status(200).json({
      success: true,
      message: "Manager access granted"
    });
  }
);

export default router;
