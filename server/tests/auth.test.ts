import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { Session } from "../src/models/Session";
import { User } from "../src/models/User";
import { loadConfig } from "../src/config/env";
import { EMAIL, ORIGIN, PASSWORD, makeApp, resetDb, startDb, stopDb } from "./helpers";

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetDb);

const cookieValue = (res: request.Response, name: string): string | undefined => {
  const raw = ([] as string[]).concat((res.headers["set-cookie"] as unknown as string[]) ?? []).find((c) => c.startsWith(`${name}=`));
  return raw?.split(";")[0].slice(name.length + 1);
};
const cookieHeader = (access?: string, refresh?: string) =>
  [access && `arc_access=${access}`, refresh && `arc_refresh=${refresh}`].filter(Boolean).join("; ");

async function login(app = makeApp()) {
  const res = await request(app).post("/api/v1/auth/login").send({ email: EMAIL, password: PASSWORD });
  return { res, access: cookieValue(res, "arc_access")!, refresh: cookieValue(res, "arc_refresh")! };
}

describe("login", () => {
  it("signs in and sets HttpOnly cookies, refresh scoped to the auth path", async () => {
    const { res, access, refresh } = await login();
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(EMAIL);
    expect(access && refresh).toBeTruthy();
    const raw = ([] as string[]).concat(res.headers["set-cookie"] as unknown as string[]).join("\n");
    expect(raw).toMatch(/arc_access=.*HttpOnly/);
    expect(raw).toMatch(/arc_refresh=.*Path=\/api\/v1\/auth.*HttpOnly/);
    expect(raw).toMatch(/SameSite=Lax/);
  });

  it("rejects a wrong password and an unknown email with the same envelope", async () => {
    const app = makeApp();
    const bad = await request(app).post("/api/v1/auth/login").send({ email: EMAIL, password: "wrong-password-x" });
    const none = await request(app).post("/api/v1/auth/login").send({ email: "nobody@example.test", password: "wrong-password-x" });
    for (const r of [bad, none]) {
      expect(r.status).toBe(401);
      expect(r.body.error.code).toBe("invalid_credentials");
      expect(r.body.error.requestId).toBeTruthy();
    }
    expect(bad.body.error.message).toBe(none.body.error.message);
  });

  it("rejects NoSQL operator objects and malformed input", async () => {
    const app = makeApp();
    const r = await request(app).post("/api/v1/auth/login").send({ email: { $gt: "" }, password: { $gt: "" } });
    expect(r.status).toBe(400);
    expect((await request(app).post("/api/v1/auth/login").send({})).status).toBe(400);
  });

  it("rate-limits repeated failures", async () => {
    const app = makeApp({ loginLimit: 3 });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push((await request(app).post("/api/v1/auth/login").send({ email: EMAIL, password: "wrong-password-x" })).status);
    }
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses[4]).toBe(429);
  });

  it("has no public registration endpoint", async () => {
    const r = await request(makeApp()).post("/api/v1/auth/signup").send({ email: "x@example.test", password: "whatever-long-1!" });
    expect(r.status).toBe(404);
  });
});

describe("protected access", () => {
  it("rejects requests without a cookie, with a tampered token, and with a refresh token in place of access", async () => {
    const app = makeApp();
    expect((await request(app).get("/api/v1/auth/me")).status).toBe(401);
    const { access, refresh } = await login(app);
    expect((await request(app).get("/api/v1/auth/me").set("Cookie", cookieHeader(access + "x"))).status).toBe(401);
    expect((await request(app).get("/api/v1/auth/me").set("Cookie", cookieHeader(refresh))).status).toBe(401);
  });

  it("returns the user for a valid session", async () => {
    const app = makeApp();
    const { access } = await login(app);
    const me = await request(app).get("/api/v1/auth/me").set("Cookie", cookieHeader(access));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(EMAIL);
    expect(JSON.stringify(me.body)).not.toMatch(/passwordHash/);
  });

  it("returns the JSON error envelope for unknown routes", async () => {
    const r = await request(makeApp()).get("/api/v1/nope");
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe("not_found");
  });
});

describe("sessions across devices", () => {
  it("keeps two devices signed in at once and logout ends only its own", async () => {
    const app = makeApp();
    const a = await login(app);
    const b = await login(app);
    expect(await Session.countDocuments()).toBe(2);

    await request(app).post("/api/v1/auth/logout").set("Cookie", cookieHeader(a.access, a.refresh));
    expect((await request(app).get("/api/v1/auth/me").set("Cookie", cookieHeader(a.access))).status).toBe(401);
    expect((await request(app).get("/api/v1/auth/me").set("Cookie", cookieHeader(b.access))).status).toBe(200);
    expect((await request(app).post("/api/v1/auth/refresh").set("Cookie", cookieHeader(undefined, a.refresh))).status).toBe(401);
    expect((await request(app).post("/api/v1/auth/refresh").set("Cookie", cookieHeader(undefined, b.refresh))).status).toBe(200);
  });

  it("refresh rotates the token; the old one works only inside the grace window, then fails", async () => {
    const app = makeApp();
    const { refresh } = await login(app);
    const r1 = await request(app).post("/api/v1/auth/refresh").set("Cookie", cookieHeader(undefined, refresh));
    expect(r1.status).toBe(200);
    const rotated = cookieValue(r1, "arc_refresh")!;
    expect(rotated).not.toBe(refresh);

    // a second tab still holding the old token: new access token, no rotation
    const r2 = await request(app).post("/api/v1/auth/refresh").set("Cookie", cookieHeader(undefined, refresh));
    expect(r2.status).toBe(200);
    expect(cookieValue(r2, "arc_access")).toBeTruthy();
    expect(cookieValue(r2, "arc_refresh")).toBeUndefined();

    // after the grace window the old token is dead; the rotated one still works
    const expired = makeApp({ refreshGraceMs: -1 });
    expect((await request(expired).post("/api/v1/auth/refresh").set("Cookie", cookieHeader(undefined, refresh))).status).toBe(401);
    expect((await request(app).post("/api/v1/auth/refresh").set("Cookie", cookieHeader(undefined, rotated))).status).toBe(200);
  });

  it("concurrent refreshes with the same token all succeed and leave exactly one valid current token", async () => {
    const app = makeApp();
    const { refresh } = await login(app);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => request(app).post("/api/v1/auth/refresh").set("Cookie", cookieHeader(undefined, refresh)))
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    const rotatedBy = results.filter((r) => cookieValue(r, "arc_refresh"));
    expect(rotatedBy).toHaveLength(1);
  });

  it("rejects expired or revoked sessions even with a valid access token", async () => {
    const app = makeApp();
    const { access } = await login(app);
    await Session.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await request(app).get("/api/v1/auth/me").set("Cookie", cookieHeader(access))).status).toBe(401);
  });

  it("rejects a refresh token signed with the wrong secret", async () => {
    const app = makeApp();
    const { refresh } = await login(app);
    const other = makeApp({ refreshSecret: "another-secret" });
    expect((await request(other).post("/api/v1/auth/refresh").set("Cookie", cookieHeader(undefined, refresh))).status).toBe(401);
  });
});

describe("origin policy", () => {
  it("rejects state-changing requests from a foreign origin and allows the ARC origin", async () => {
    const app = makeApp();
    const bad = await request(app).post("/api/v1/auth/login").set("Origin", "https://evil.example").send({ email: EMAIL, password: PASSWORD });
    expect(bad.status).toBe(403);
    expect(bad.body.error.code).toBe("origin_not_allowed");
    const good = await request(app).post("/api/v1/auth/login").set("Origin", ORIGIN).send({ email: EMAIL, password: PASSWORD });
    expect(good.status).toBe(200);
  });
});

describe("health and config", () => {
  it("health exposes only status", async () => {
    const r = await request(makeApp()).get("/api/v1/health");
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(["db", "status"]);
  });

  it("config validation names bad variables without leaking values", () => {
    expect(() => loadConfig({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toThrow(/MONGODB_URI/);
    const same = { MONGODB_URI: "m", JWT_ACCESS_SECRET: "same", JWT_REFRESH_SECRET: "same", APP_ORIGIN: "o" } as NodeJS.ProcessEnv;
    expect(() => loadConfig(same)).toThrow(/differ/);
    const short = { ...same, NODE_ENV: "production", JWT_REFRESH_SECRET: "other" } as NodeJS.ProcessEnv;
    expect(() => loadConfig(short)).toThrow(/32/);
  });

  it("user model stores a single user with unique email", async () => {
    await expect(User.create({ email: EMAIL, passwordHash: "x" })).rejects.toThrow();
  });
});
