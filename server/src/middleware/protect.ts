import type { RequestHandler } from "express";
import mongoose from "mongoose";
import type { AppConfig } from "../config/env";
import { Session } from "../models/Session";
import { verifyAccess } from "../utils/tokens";
import { sendError } from "../utils/errors";

export const ACCESS_COOKIE = "arc_access";
export const REFRESH_COOKIE = "arc_refresh";

// Verifies the access token and that its device session is still active (so logout is immediate).
export const protect = (config: AppConfig): RequestHandler => async (req, res, next) => {
  const token = req.cookies?.[ACCESS_COOKIE];
  const payload = typeof token === "string" ? verifyAccess(config, token) : null;
  if (!payload || !mongoose.isValidObjectId(payload.sid)) {
    return sendError(req, res, 401, "unauthenticated", "Not signed in");
  }
  const active = await Session.exists({
    _id: payload.sid,
    userId: payload.sub,
    revokedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  });
  if (!active) return sendError(req, res, 401, "unauthenticated", "Session ended");
  req.userId = payload.sub;
  req.sessionId = payload.sid;
  next();
};
