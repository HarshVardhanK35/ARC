import { Router, Response } from "express";
import bcrypt from "bcryptjs";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { AppConfig } from "../config/env";
import { User } from "../models/User";
import { Session } from "../models/Session";
import { ACCESS_COOKIE, REFRESH_COOKIE, protect } from "../middleware/protect";
import { hashToken, signAccess, signRefresh, verifyRefresh } from "../utils/tokens";
import { sendError } from "../utils/errors";

// Real hash nobody knows: unknown emails cost the same time as wrong passwords.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

const loginSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200) });

export function authRouter(config: AppConfig): Router {
  const router = Router();
  const prod = config.nodeEnv === "production";

  const base = { httpOnly: true, secure: prod, sameSite: "lax" as const };
  const setCookies = (res: Response, access: string | null, refresh: string | null) => {
    if (access) res.cookie(ACCESS_COOKIE, access, { ...base, path: "/", maxAge: config.accessMinutes * 60_000 });
    // The refresh token is only ever sent to the auth endpoints.
    if (refresh) res.cookie(REFRESH_COOKIE, refresh, { ...base, path: "/api/v1/auth", maxAge: config.refreshDays * 86_400_000 });
  };
  const clearCookies = (res: Response) => {
    res.clearCookie(ACCESS_COOKIE, { ...base, path: "/" });
    res.clearCookie(REFRESH_COOKIE, { ...base, path: "/api/v1/auth" });
  };

  const loginLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: config.loginLimit,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => sendError(req, res, 429, "rate_limited", "Too many attempts. Try again later."),
  });
  const refreshLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => sendError(req, res, 429, "rate_limited", "Too many attempts. Try again later."),
  });

  router.post("/login", loginLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return sendError(req, res, 400, "invalid_input", "Invalid input");
    const { email, password } = parsed.data;

    // Typed string coercion blocks NoSQL operator objects; email is a validated string here.
    const user = await User.findOne({ email: email.toLowerCase() }).select("+passwordHash");
    const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !ok) return sendError(req, res, 401, "invalid_credentials", "Invalid email or password");

    const session = new Session({
      userId: user._id,
      refreshHash: "pending",
      userAgent: (req.get("user-agent") ?? "").slice(0, 300),
      expiresAt: new Date(Date.now() + config.refreshDays * 86_400_000),
    });
    const payload = { sub: user.id as string, sid: session.id as string };
    const refresh = signRefresh(config, payload);
    session.refreshHash = hashToken(refresh);
    await session.save();

    setCookies(res, signAccess(config, payload), refresh);
    res.json({ user: { id: user.id, email: user.email } });
  });

  router.get("/me", protect(config), async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) return sendError(req, res, 401, "unauthenticated", "User not found");
    res.json({ user: { id: user.id, email: user.email, timezone: user.timezone } });
  });

  router.post("/refresh", refreshLimiter, async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    const payload = typeof token === "string" ? verifyRefresh(config, token) : null;
    const fail = () => {
      clearCookies(res);
      sendError(req, res, 401, "unauthenticated", "Session expired");
    };
    if (!payload) return fail();

    const sent = hashToken(token);
    const now = new Date();
    const live = { _id: payload.sid, userId: payload.sub, revokedAt: { $exists: false }, expiresAt: { $gt: now } };
    const next = signRefresh(config, payload);

    // Atomic rotation: only the request presenting the current token wins; this device's other tabs
    // that present the just-replaced token inside the grace window only get a fresh access token.
    const rotated = await Session.findOneAndUpdate(
      { ...live, refreshHash: sent },
      { $set: { refreshHash: hashToken(next), previousRefreshHash: sent, previousRefreshAt: now, lastUsedAt: now } }
    );
    if (rotated) {
      setCookies(res, signAccess(config, payload), next);
      return void res.json({ ok: true });
    }
    const graceStart = new Date(now.getTime() - config.refreshGraceMs);
    const graced = await Session.exists({ ...live, previousRefreshHash: sent, previousRefreshAt: { $gte: graceStart } });
    if (!graced) return fail();
    setCookies(res, signAccess(config, payload), null);
    res.json({ ok: true });
  });

  router.post("/logout", async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    const payload = typeof token === "string" ? verifyRefresh(config, token) : null;
    if (payload) {
      await Session.updateOne({ _id: payload.sid, userId: payload.sub, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
    }
    clearCookies(res);
    res.json({ ok: true });
  });

  return router;
}
