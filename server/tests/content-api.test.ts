import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { createCatalogStore } from "../src/content/store";
import { EMAIL, PASSWORD, resetDb, startDb, stopDb, testConfig } from "./helpers";
import { baseCatalog, cleanupContentDirs, makeContentDir } from "./contentFixture";

beforeAll(startDb);
afterAll(async () => {
  cleanupContentDirs();
  await stopDb();
});
beforeEach(resetDb);

const cookies = (res: request.Response) =>
  ([] as string[]).concat((res.headers["set-cookie"] as unknown as string[]) ?? []).map((c) => c.split(";")[0]).join("; ");

function setup() {
  const d = makeContentDir();
  const store = createCatalogStore(d.dir, { requireLock: false });
  expect(store.reload().ok).toBe(true);
  return { d, app: createApp(testConfig(), { catalog: store }) };
}

async function signedIn(app: ReturnType<typeof createApp>) {
  const res = await request(app).post("/api/v1/auth/login").send({ email: EMAIL, password: PASSWORD });
  return cookies(res);
}

describe("GET /api/v1/curriculum", () => {
  it("rejects unauthenticated requests", async () => {
    const { app } = setup();
    const res = await request(app).get("/api/v1/curriculum");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthenticated");
  });

  it("returns the public catalog projection and nothing private", async () => {
    const { app, d } = setup();
    const res = await request(app).get("/api/v1/curriculum").set("Cookie", await signedIn(app));
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(Object.keys(res.body).sort()).toEqual(["categories", "contentVersion", "schemaVersion", "skills"]);
    expect(res.body.contentVersion).toBe("t-1");
    const js = res.body.skills.find((s: { id: string }) => s.id === "js");
    expect(Object.keys(js).sort()).toEqual(["availability", "categoryId", "id", "order", "outline", "prerequisiteSkillIds", "priority", "targetProficiency", "title", "topics"]);
    // Only published topics are listed; the draft is invisible. The fixture is flagged and does not make the skill "available" by itself.
    expect(js.topics.map((t: { id: string }) => t.id)).toEqual(["js.t1", "js.fx"]);
    expect(js.topics.find((t: { id: string }) => t.id === "js.fx").fixture).toBe(true);
    expect(js.availability).toEqual({ status: "available", publishedTopics: 1 });
    const ts = res.body.skills.find((s: { id: string }) => s.id === "ts");
    expect(ts.availability).toEqual({ status: "outline-only", publishedTopics: 0 });
    const text = JSON.stringify(res.body);
    for (const leak of ["lessonPath", "lessons/", "sha256", "digest", "passwordHash", d.dir, "progress", "completed"]) expect(text).not.toContain(leak);
  });
});

describe("GET /api/v1/topics/:topicId/lesson", () => {
  it("rejects unauthenticated requests", async () => {
    const { app } = setup();
    expect((await request(app).get("/api/v1/topics/js.t1/lesson")).status).toBe(401);
  });

  it("returns a published lesson with navigation and no internals", async () => {
    const { app, d } = setup();
    const res = await request(app).get("/api/v1/topics/js.t1/lesson").set("Cookie", await signedIn(app));
    expect(res.status).toBe(200);
    expect(res.body.markdown).toBe("# Real topic\n\nBody.\n");
    expect(res.body.skill).toEqual({ id: "js", title: "JS" });
    expect(res.body.topic).toMatchObject({ id: "js.t1", fixture: false, importance: "essential" });
    expect(res.body.navigation).toEqual({ previous: null, next: null }); // the fixture does not leak into real navigation
    expect(res.body.topic).toMatchObject({ hasExercises: false, hasKnowledgeCheck: true });
    expect(JSON.stringify(res.body)).not.toContain(d.dir);
    const fx = await request(app).get("/api/v1/topics/js.fx/lesson").set("Cookie", await signedIn(app));
    expect(fx.body.topic.fixture).toBe(true);
    expect(fx.body.navigation).toEqual({ previous: null, next: null });
  });

  it("answers 404 for unknown, draft and validated-but-unpublished topics", async () => {
    const c = baseCatalog();
    c.topics.push({ id: "js.val", skillId: "js", title: "Validated", importance: "important", prerequisiteTopicIds: [], order: 4, estimatedLearningMinutes: 5, estimatedPracticeMinutes: 5, lessonPath: "lessons/js/val.md", exerciseIds: [], assessmentBlueprintId: "bp-1", readiness: "validated" });
    const d = makeContentDir(c, { "lessons/js/t1.md": "x", "lessons/js/fx.md": "y", "lessons/js/val.md": "unpublished text" });
    const store = createCatalogStore(d.dir, { requireLock: false });
    expect(store.reload().ok).toBe(true);
    const app = createApp(testConfig(), { catalog: store });
    const cookie = await signedIn(app);
    for (const id of ["nope", "js.draft", "js.val"]) {
      const res = await request(app).get(`/api/v1/topics/${id}/lesson`).set("Cookie", cookie);
      expect(res.status, id).toBe(404);
      expect(res.body.error.code).toBe("not_found");
      expect(JSON.stringify(res.body)).not.toContain("unpublished text");
    }
  });

  it("is unavailable when no catalog is mounted (auth routes unaffected)", async () => {
    const app = createApp(testConfig());
    expect((await request(app).get("/api/v1/curriculum")).status).toBe(404);
    expect((await request(app).get("/api/v1/health")).status).toBe(200);
  });
});
