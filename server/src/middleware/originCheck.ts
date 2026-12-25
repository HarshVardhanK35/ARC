import type { RequestHandler } from "express";
import { sendError } from "../utils/errors";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

// CSRF defence in addition to SameSite cookies: browsers always send Origin on cross-site writes,
// so a state-changing request whose Origin is not an allowed ARC origin is rejected.
// Requests without Origin (curl, tests, server-to-server) carry no browser cookies jar risk and pass.
export const originCheck = (allowed: string[]): RequestHandler => (req, res, next) => {
  if (SAFE.has(req.method)) return next();
  const origin = req.get("origin");
  if (origin && !allowed.includes(origin)) {
    return sendError(req, res, 403, "origin_not_allowed", "Request origin is not allowed");
  }
  next();
};
