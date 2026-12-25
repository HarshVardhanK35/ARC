import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { APP_ROOT, SAMPLE_CONTENT_DIR, loadConfig, resolveContentDir } from "../src/config/env";
import { createCatalogStore } from "../src/content/store";
import { startDb, stopDb, testConfig } from "./helpers";

beforeAll(startDb);
afterAll(stopDb);

const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `arc-${name}-`));
const baseEnv = { NODE_ENV: "production", MONGODB_URI: "mongodb://x/arc", JWT_ACCESS_SECRET: "a".repeat(40), JWT_REFRESH_SECRET: "b".repeat(40), APP_ORIGIN: "https://arc.example.test", CONTENT_DIR: "/srv/private/content" };

describe("content directory resolution (private content versus sample content)", () => {
  const root = tmp("root");
  fs.mkdirSync(path.join(root, "app", "sample-content"), { recursive: true });
  const app = path.join(root, "app");
  const workspace = path.join(root, "content");

  it("production requires an explicit CONTENT_DIR and never falls back", () => {
    expect(() => resolveContentDir({ nodeEnv: "production", appRoot: app })).toThrow(/CONTENT_DIR is required in production/);
    fs.mkdirSync(workspace, { recursive: true });
    fs.writeFileSync(path.join(workspace, "catalog.json"), "{}");
    expect(() => resolveContentDir({ nodeEnv: "production", appRoot: app })).toThrow(/CONTENT_DIR is required/); // real content next to the app is not used implicitly either
  });

  it("production refuses the sample content, however it is named", () => {
    expect(() => resolveContentDir({ nodeEnv: "production", appRoot: app, contentDir: "sample-content" })).toThrow(/sample content/);
    expect(() => resolveContentDir({ nodeEnv: "production", appRoot: app, contentDir: path.join(app, "sample-content", "nested") })).toThrow(/sample content/);
    expect(() => resolveContentDir({ nodeEnv: "production", appRoot: app, contentDir: path.join(app, "sample-content", "..", "sample-content") })).toThrow(/sample content/);
  });

  it("production accepts an explicit directory (absolute, or relative to the application root)", () => {
    expect(resolveContentDir({ nodeEnv: "production", appRoot: app, contentDir: ".private-content/content" })).toEqual({ dir: path.join(app, ".private-content", "content"), source: "env" });
    expect(resolveContentDir({ nodeEnv: "production", appRoot: app, contentDir: path.join(root, "elsewhere") }).source).toBe("env");
  });

  it("development prefers the real content next to the app, else the sample", () => {
    expect(resolveContentDir({ nodeEnv: "development", appRoot: app })).toEqual({ dir: workspace, source: "workspace" });
    const bare = tmp("bare");
    fs.mkdirSync(path.join(bare, "app"), { recursive: true });
    expect(resolveContentDir({ nodeEnv: "test", appRoot: path.join(bare, "app") })).toEqual({ dir: path.join(bare, "app", "sample-content"), source: "sample" });
    expect(resolveContentDir({ nodeEnv: "development", appRoot: app, contentDir: "x/y" }).source).toBe("env");
  });

  it("the real application root holds the sample content directory", () => {
    expect(SAMPLE_CONTENT_DIR).toBe(path.join(APP_ROOT, "sample-content"));
    expect(fs.existsSync(path.join(SAMPLE_CONTENT_DIR, "catalog.json"))).toBe(true);
    expect(fs.existsSync(path.join(SAMPLE_CONTENT_DIR, "release-lock.json"))).toBe(true);
  });
});

describe("production environment validation", () => {
  it("accepts a complete production environment", () => {
    const c = loadConfig(baseEnv);
    expect(c).toMatchObject({ nodeEnv: "production", contentSource: "env", allowedOrigins: ["https://arc.example.test"] });
    expect(c.clientDir).toBe(path.join(APP_ROOT, "client", "dist")); // served by Express in production
  });
  it("rejects missing or sample content, non-https origins and short secrets", () => {
    expect(() => loadConfig({ ...baseEnv, CONTENT_DIR: undefined })).toThrow(/CONTENT_DIR is required/);
    expect(() => loadConfig({ ...baseEnv, CONTENT_DIR: "sample-content" })).toThrow(/sample content/);
    expect(() => loadConfig({ ...baseEnv, APP_ORIGIN: "http://arc.example.test" })).toThrow(/https/);
    expect(() => loadConfig({ ...baseEnv, APP_ORIGIN: "https://arc.example.test/app" })).toThrow(/https/);
    expect(() => loadConfig({ ...baseEnv, APP_ORIGIN: "" })).toThrow();
    expect(() => loadConfig({ ...baseEnv, JWT_ACCESS_SECRET: "short" })).toThrow(/32 characters/);
    expect(() => loadConfig({ ...baseEnv, JWT_REFRESH_SECRET: baseEnv.JWT_ACCESS_SECRET })).toThrow(/must differ/);
  });
  it("development keeps the Vite flow: no Express-served client unless asked", () => {
    const d = loadConfig({ ...baseEnv, NODE_ENV: "development", APP_ORIGIN: "http://localhost:5180", CONTENT_DIR: undefined });
    expect(d.clientDir).toBeNull();
    expect(loadConfig({ ...baseEnv, NODE_ENV: "development", SERVE_CLIENT: "true", CONTENT_DIR: "x" }).clientDir).not.toBeNull();
  });
});

describe("Express serves the built frontend next to the API", () => {
  const dist = tmp("dist");
  const secretDir = path.join(path.dirname(dist), `${path.basename(dist)}-content`);
  fs.mkdirSync(path.join(dist, "assets"), { recursive: true });
  fs.mkdirSync(secretDir, { recursive: true });
  fs.writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>ARC</title><div id=root></div>");
  fs.writeFileSync(path.join(dist, "assets", "app-abc123.js"), "console.log('app')");
  fs.writeFileSync(path.join(dist, ".hidden"), "dotfile secret");
  fs.writeFileSync(path.join(secretDir, "catalog.json"), "PRIVATE-CATALOG-MARKER");
  const store = createCatalogStore(SAMPLE_CONTENT_DIR);
  store.reload();
  const mk = (over = {}) => createApp(testConfig(over), { catalog: store, clientDir: dist });

  it("serves the single-page app for app routes and hashed assets with long caching", async () => {
    const app = mk();
    for (const p of ["/", "/dashboard", "/lab/some-exercise", "/practice/interviews/abc123"]) {
      const r = await request(app).get(p);
      expect(r.status, p).toBe(200);
      expect(r.headers["content-type"]).toMatch(/text\/html/);
      expect(r.text).toContain('<div id=root>');
      expect(r.headers["cache-control"]).toBe("no-cache");
    }
    const a = await request(app).get("/assets/app-abc123.js");
    expect(a.status).toBe(200);
    expect(a.headers["cache-control"]).toMatch(/immutable/);
    expect((await request(app).get("/index.html")).headers["cache-control"]).toBe("no-cache");
  });

  it("never turns an unknown API path or a missing file into the app shell", async () => {
    const app = mk();
    for (const p of ["/api/v1/nope", "/api/v1/zzz/yyy", "/api/other", "/api"]) {
      const r = await request(app).get(p);
      expect(r.status, p).toBe(404);
      expect(r.headers["content-type"]).toMatch(/json/);
      expect(r.text).not.toContain("<div id=root>");
    }
    for (const p of ["/missing.js", "/assets/gone.css", "/favicon.ico"]) expect((await request(app).get(p)).status, p).toBe(404);
    expect((await request(app).post("/dashboard").send({})).status).toBe(404); // only GET and HEAD reach the shell
  });

  it("keeps the API, authentication and error handling in place", async () => {
    const app = mk();
    expect((await request(app).get("/api/v1/health")).body).toEqual({ status: "ok", db: "up" });
    expect((await request(app).get("/api/v1/progress")).status).toBe(401);
    expect((await request(app).get("/api/v1/lab/exercises/%E0%A4%A")).status).toBeGreaterThanOrEqual(400);
    expect((await request(app).post("/api/v1/auth/login").set("Origin", "https://evil.example").send({})).status).toBe(403);
  });

  it("exposes nothing but the client build: no private content, dotfiles or traversal", async () => {
    const app = mk();
    const probes = ["/content/catalog.json", "/../content/catalog.json", "/%2e%2e/" + path.basename(secretDir) + "/catalog.json", "/.hidden", "/catalog.json", "/release-lock.json", "/.private-content/content/catalog.json", "/server/.env", "/.env"];
    for (const p of probes) {
      const r = await request(app).get(p);
      expect(r.text, p).not.toContain("PRIVATE-CATALOG-MARKER");
      expect(r.text, p).not.toContain("dotfile secret");
    }
    expect((await request(app).get("/.hidden")).headers["content-type"] ?? "").not.toMatch(/octet-stream|text\/plain/);
  });

  it("sends the security headers, and upgrade-insecure-requests only in production", async () => {
    const dev = await request(mk()).get("/dashboard");
    expect(dev.headers["x-content-type-options"]).toBe("nosniff");
    expect(dev.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(dev.headers["content-security-policy"]).not.toContain("upgrade-insecure-requests");
    expect(dev.headers["x-powered-by"]).toBeUndefined();
    const prod = await request(mk({ nodeEnv: "production" })).get("/dashboard");
    expect(prod.headers["content-security-policy"]).toContain("upgrade-insecure-requests");
    expect(prod.headers["strict-transport-security"]).toBeDefined();
  });

  it("refuses to start when the client build is missing", () => {
    expect(() => createApp(testConfig(), { catalog: store, clientDir: path.join(dist, "nope") })).toThrow(/client build is missing/);
  });

  it("does not serve the client at all unless configured (development keeps using the Vite server)", async () => {
    const app = createApp(testConfig(), { catalog: store });
    expect((await request(app).get("/dashboard")).status).toBe(404);
  });
});
