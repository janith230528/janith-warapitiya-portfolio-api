import { Router } from "express";

import {
  getHealth,
  getDatabaseHealth,
} from "../controllers/health.controller.js";

const healthRoutes = Router();

healthRoutes.get("/", getHealth);

healthRoutes.get("/database", getDatabaseHealth);

export default healthRoutes;