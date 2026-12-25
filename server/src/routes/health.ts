import { Router } from "express";
import mongoose from "mongoose";

export const healthRouter = Router();

// Minimal status, no secrets or configuration.
healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok", db: mongoose.connection.readyState === 1 ? "up" : "down" });
});
