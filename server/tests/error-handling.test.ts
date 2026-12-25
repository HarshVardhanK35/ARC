import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import type { CatalogStore } from "../src/content/store";
import { EMAIL, PASSWORD, resetDb, startDb, stopDb, testConfig } from "./helpers";
import { setupPractice } from "./practiceFixture";

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetDb);

const ENVELOPE = (b: any) => b?.error && typeof b.error.code === "string" && typeof b.error.message === "string" && typeof b.error.requestId === "string";
const PATHS = [
  "/practice/exercises/%E0%A4%A", "/lab/exercises/%E0%A4%A", "/tracks/units/%E0%A4%A", "/tracks/questions/%E0%A4%A", "/interviews/%E0%A4%A", "/revisions/%E0%A4%A",
  "/topics/%E0%A4%A/lesson", "/topics/%E0%A4%A/progress", "/progress/skills/%E0%A4%A", "/lab/exercises/%", "/lab/exercises/%zz",
];

describe("HTTP-01: malformed URL encoding", () => {
  it("answers 400 with the standard envelope on every parameterised route, signed in or not", async () => {
    const env = await setupPractice();
    for (const p of PATHS) {
      const signedIn = await request(env.app).get(`/api/v1${p}`).set("Cookie", env.cookie);
      expect(signedIn.status, p).toBe(400);
      expect(ENVELOPE(signedIn.body), p).toBe(true);
      expect(signedIn.body.error.code).toBe("invalid_request");
      expect(JSON.stringify(signedIn.body)).not.toMatch(/URIError|decode|stack|node_modules/i);
      const anon = await request(env.app).get(`/api/v1${p}`);
      expect([400, 401], `anon ${p}`).toContain(anon.status); // authentication runs first on protected routers; never a 5xx
    }
  });

  it("leaves valid encoded ids and ordinary 404s alone", async () => {
    const env = await setupPractice();
    expect((await request(env.app).get("/api/v1/lab/exercises/some%20thing").set("Cookie", env.cookie)).status).toBe(404);
    expect((await request(env.app).get("/api/v1/nope/at/all").set("Cookie", env.cookie)).status).toBe(404);
  });

  it("keeps the existing client-error handling for bad JSON and oversize bodies", async () => {
    const env = await setupPractice();
    const bad = await request(env.app).post("/api/v1/auth/login").set("content-type", "application/json").send("{");
    expect(bad.status).toBe(400);
    const big = await request(env.app).post("/api/v1/auth/login").set("content-type", "application/json").send(JSON.stringify({ x: "y".repeat(200_000) }));
    expect(big.status).toBe(413);
    expect(ENVELOPE(big.body)).toBe(true);
  });

  it("still answers 500 (generic message, no internals) for a genuine internal failure", async () => {
    const failing: CatalogStore = { reload: () => ({ ok: true, errors: [], warnings: [] }), snapshot: () => { throw new Error("secret internal detail /var/app/x.js"); } };
    const app = createApp(testConfig(), { catalog: failing });
    const login = await request(app).post("/api/v1/auth/login").send({ email: EMAIL, password: PASSWORD });
    const cookie = ([] as string[]).concat(login.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ");
    const r = await request(app).get("/api/v1/curriculum").set("Cookie", cookie);
    expect(r.status).toBe(500);
    expect(r.body.error).toMatchObject({ code: "server_error", message: "Something went wrong" });
    expect(JSON.stringify(r.body)).not.toMatch(/secret internal|\/var\/app/);
  });
});
