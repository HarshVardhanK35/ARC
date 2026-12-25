import jwt from "jsonwebtoken";
import crypto from "crypto";
import type { AppConfig } from "../config/env";

export interface TokenPayload {
  sub: string; // user id
  sid: string; // session id
}

export const signAccess = (c: AppConfig, p: TokenPayload) =>
  jwt.sign({ sub: p.sub, sid: p.sid, typ: "access" }, c.accessSecret, { expiresIn: c.accessMinutes * 60 });

// A random jti makes every refresh token unique, even when issued in the same second.
export const signRefresh = (c: AppConfig, p: TokenPayload) =>
  jwt.sign({ sub: p.sub, sid: p.sid, typ: "refresh", jti: crypto.randomUUID() }, c.refreshSecret, {
    expiresIn: c.refreshDays * 86400,
  });

function verify(token: string, secret: string, typ: string): TokenPayload | null {
  try {
    const p = jwt.verify(token, secret);
    if (typeof p === "string" || p.typ !== typ || typeof p.sub !== "string" || typeof p.sid !== "string") return null;
    return { sub: p.sub, sid: p.sid };
  } catch {
    return null;
  }
}

export const verifyAccess = (c: AppConfig, t: string) => verify(t, c.accessSecret, "access");
export const verifyRefresh = (c: AppConfig, t: string) => verify(t, c.refreshSecret, "refresh");
export const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
