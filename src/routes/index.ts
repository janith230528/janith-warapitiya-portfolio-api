import adminRoutes from "./admin.routes.js";
import { Router } from "express";
import healthRoutes from "./health.routes.js";

const router = Router();

router.get("/", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Janith Warapitiya Portfolio API",
    version: "1.0.0",
  });
});

router.use("/api/v1/health", healthRoutes);

router.use("/api/v1/admin", adminRoutes);

import { portfolio } from "./portfolio.js";
router.use("/api/v1/portfolio", portfolio);
export default router;
