import type { RequestHandler } from "express";
import { prisma } from "../config/database.js";

export const getHealth: RequestHandler = (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Server is running successfully",
    timestamp: new Date().toISOString()
  });
};

export const getDatabaseHealth: RequestHandler =
  async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;

      res.status(200).json({
        success: true,
        message: "Database connected successfully",
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        success: false,
        message: "Database connection failed",
        timestamp: new Date().toISOString(),
      });
    }
  };
