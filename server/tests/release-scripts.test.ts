import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

// Tests for the deployment helpers that live in the application root (scripts/ and .github/): the private-content fetch, the release gate,
// the exact-commit Render deploy, and the structure of the workflow files. All data is local and synthetic; nothing is contacted.
const APP = path.resolve(__dirname, "..", "..");
const load = async (rel: string) => (await import(pathToFileURL(path.join(APP, rel)).href)) as any;
const tmp = (n: string) => fs.mkdtempSync(path.join(os.tmpdir(), `arc-${n}-`));
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const identity = ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false"];
const TOKEN = "TOKEN-VALUE-THAT-MUST-NEVER-LEAK-0123456789";

function makeSource(files: Record<string, string>) {
  const base = tmp("src");
  const repo = path.join(base, "owner", "content-repo.git");
  fs.mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  git(repo, "config", "uploadpack.allowAnySHA1InWant", "true");
  for (const [f, t] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.writeFileSync(path.join(repo, f), t);
  }
  git(repo, "add", "-A");
  git(repo, ...identity, "commit", "-q", "-m", "content");
  return { base: pathToFileURL(base).href, sha: git(repo, "rev-parse", "HEAD") };
}
const walk = (d: string, out: string[] = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) (e.isDirectory() ? walk(path.join(d, e.name), out) : out.push(path.join(d, e.name)));
  return out;
};

describe("private content retrieval (scripts/fetch-private-content.mjs)", () => {
  afterEach(() => vi.restoreAllMocks());
  const setup = async (over: Record<string, string | undefined> = {}) => {
    const mod = await load("scripts/fetch-private-content.mjs");
    const src = makeSource({ "catalog.json": '{"private":"catalog"}', "release-lock.json": '{"lock":1}', "lessons/a.md": "# private lesson" });
    const app = tmp("app");
    fs.mkdirSync(path.join(app, "client"), { recursive: true });
    fs.writeFileSync(path.join(app, "content-ref.txt"), `# pinned\n${src.sha}\n`);
    const env = { CONTENT_REPO: "owner/content-repo", CONTENT_REPO_TOKEN: TOKEN, CONTENT_GIT_BASE: src.base, ...over };
    return { mod, src, app, env: env as Record<string, string | undefined> };
  };

  it("fetches exactly the pinned commit, outside the client directory, without Git metadata or credentials", async () => {
    const { mod, src, app, env } = await setup();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const r = mod.fetchContent(env, app);
    expect(r.commit).toBe(src.sha);
    const out = path.join(app, ".private-content");
    expect(fs.readFileSync(path.join(out, "content", "catalog.json"), "utf8")).toContain("private");
    expect(fs.existsSync(path.join(out, "content", ".git"))).toBe(false); // no Git metadata in the artifact
    expect(fs.existsSync(path.join(app, "client", "dist"))).toBe(false); // never inside the served directory
    const info = JSON.parse(fs.readFileSync(path.join(out, "content-build-info.json"), "utf8"));
    expect(info).toMatchObject({ contentRepo: "owner/content-repo", contentCommit: src.sha });
    for (const f of walk(out)) expect(fs.readFileSync(f, "utf8"), f).not.toContain(TOKEN); // no credential on disk
    expect(log.mock.calls.flat().join("\n")).toContain(`owner/content-repo@${src.sha.slice(0, 12)}`);
    expect(log.mock.calls.flat().join("\n")).not.toContain(TOKEN);
  });

  it("refuses an unpinned, placeholder or mismatched commit and a missing token or bad repository name, without leaking the token", async () => {
    const { mod, app, env } = await setup();
    const err = (over: Record<string, string | undefined>) => { try { mod.fetchContent({ ...env, ...over }, app); return ""; } catch (e: any) { return String(e.message); } };
    expect(err({ CONTENT_REPO_TOKEN: "" })).toMatch(/CONTENT_REPO_TOKEN is not set/);
    expect(err({ CONTENT_REPO: "no-slash" })).toMatch(/owner\/name/);
    expect(err({ CONTENT_REPO: "a/b; rm -rf" })).toMatch(/owner\/name/);
    expect(err({ CONTENT_REF: "main" })).toMatch(/40-character SHA/);
    expect(err({ CONTENT_REF: "0".repeat(40) })).toMatch(/40-character SHA/); // the placeholder in content-ref.txt
    const missing = err({ CONTENT_REF: "1".repeat(40) });
    expect(missing).toMatch(/Fetching the private content failed/);
    expect(missing).not.toContain(TOKEN);
    expect(fs.existsSync(path.join(app, ".private-content"))).toBe(false); // a failed fetch leaves nothing behind
    expect(err({ CONTENT_OUT: path.join(app, "client", "dist", "x") })).toMatch(/never be placed inside the client directory/);
  });

  it("rejects a content repository without a catalog or release lock", async () => {
    const mod = await load("scripts/fetch-private-content.mjs");
    const src = makeSource({ "lessons/a.md": "x" });
    const app = tmp("app2");
    fs.writeFileSync(path.join(app, "content-ref.txt"), src.sha);
    expect(() => mod.fetchContent({ CONTENT_REPO: "owner/content-repo", CONTENT_REPO_TOKEN: TOKEN, CONTENT_GIT_BASE: src.base }, app)).toThrow(/missing catalog.json/);
  });

  it("reads the pinned commit from content-ref.txt, ignoring comments, with CONTENT_REF as an override", async () => {
    const mod = await load("scripts/fetch-private-content.mjs");
    const app = tmp("ref");
    fs.writeFileSync(path.join(app, "content-ref.txt"), `# comment\n\n${"a".repeat(40)}\n`);
    expect(mod.readRef(app, undefined)).toBe("a".repeat(40));
    expect(mod.readRef(app, "b".repeat(40))).toBe("b".repeat(40));
  });
});

describe("release gate (.github/scripts/verify-release.mjs)", () => {
  async function repo() {
    const mod = await load(".github/scripts/verify-release.mjs");
    const dir = tmp("rel");
    git(dir, "init", "-q", "-b", "master");
    fs.writeFileSync(path.join(dir, "content-ref.txt"), `${"c".repeat(40)}\n`);
    git(dir, "add", "-A");
    git(dir, ...identity, "commit", "-q", "-m", "one");
    git(dir, "update-ref", "refs/remotes/origin/master", "HEAD");
    return { mod, dir, head: git(dir, "rev-parse", "HEAD") };
  }
  it("accepts a plain version tag on a commit that is part of master", async () => {
    const { mod, dir, head } = await repo();
    git(dir, "tag", "v1.0.0");
    expect(mod.verifyRelease({ tag: "v1.0.0", sha: head, cwd: dir })).toMatchObject({ ok: true, contentRef: "c".repeat(40) });
  });
  it("rejects malformed tags", async () => {
    const { mod, dir, head } = await repo();
    for (const tag of ["1.0.0", "v1.0", "v1.0.0-rc1", "release-1", "v01.0.0", "vX.Y.Z", "", "v1.0.0 "]) {
      expect(mod.verifyRelease({ tag, sha: head, cwd: dir }).ok, JSON.stringify(tag)).toBe(false);
    }
    for (const tag of ["v0.0.1", "v1.2.3", "v10.20.30"]) expect(mod.TAG.test(tag), tag).toBe(true);
  });
  it("rejects a tag that points at another commit than the one being built", async () => {
    const { mod, dir, head } = await repo();
    fs.writeFileSync(path.join(dir, "x.txt"), "x");
    git(dir, "add", "-A");
    git(dir, ...identity, "commit", "-q", "-m", "two");
    git(dir, "update-ref", "refs/remotes/origin/master", "HEAD");
    git(dir, "tag", "v1.0.0", head);
    const r = mod.verifyRelease({ tag: "v1.0.0", sha: git(dir, "rev-parse", "HEAD"), cwd: dir });
    expect(r.ok).toBe(false);
    expect(r.problems.join(" ")).toMatch(/points at/);
  });
  it("rejects a commit that is not part of master history", async () => {
    const { mod, dir } = await repo();
    git(dir, "checkout", "-q", "-b", "feature");
    fs.writeFileSync(path.join(dir, "f.txt"), "f");
    git(dir, "add", "-A");
    git(dir, ...identity, "commit", "-q", "-m", "feature work");
    const sha = git(dir, "rev-parse", "HEAD");
    git(dir, "tag", "v1.0.1");
    const r = mod.verifyRelease({ tag: "v1.0.1", sha, cwd: dir });
    expect(r.ok).toBe(false);
    expect(r.problems.join(" ")).toMatch(/not part of origin\/master/);
  });
  it("rejects a missing tag and an unset or placeholder content pin", async () => {
    const { mod, dir, head } = await repo();
    expect(mod.verifyRelease({ tag: "v9.9.9", sha: head, cwd: dir }).problems.join(" ")).toMatch(/not found/);
    fs.writeFileSync(path.join(dir, "content-ref.txt"), `${"0".repeat(40)}\n`);
    git(dir, "tag", "v1.0.0");
    expect(mod.verifyRelease({ tag: "v1.0.0", sha: head, cwd: dir }).problems.join(" ")).toMatch(/content-ref.txt/);
    fs.writeFileSync(path.join(dir, "content-ref.txt"), "main\n");
    expect(mod.verifyRelease({ tag: "v1.0.0", sha: head, cwd: dir }).ok).toBe(false);
  });
  it("is runnable as a command and exits non-zero on failure", async () => {
    const { dir, head } = await repo();
    git(dir, "tag", "v1.0.0");
    const script = path.join(APP, ".github", "scripts", "verify-release.mjs");
    expect(execFileSync("node", [script, "v1.0.0", head], { cwd: dir, encoding: "utf8" })).toMatch(/release check passed/);
    expect(() => execFileSync("node", [script, "nope", head], { cwd: dir, stdio: "pipe" })).toThrow();
  });
});

describe("exact-commit deploy (.github/scripts/deploy-render.mjs)", () => {
  const SHA = "d".repeat(40);
  const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
  it("requests the exact commit, verifies it, and waits for live", async () => {
    const { deployCommit } = await load(".github/scripts/deploy-render.mjs");
    const calls: any[] = [];
    const statuses = ["build_in_progress", "update_in_progress", "live"];
    const fetchImpl = async (url: string, init: any) => {
      calls.push({ url, init });
      return init.method === "POST" ? reply({ id: "dep-1", status: "created", commit: { id: SHA } }) : reply({ id: "dep-1", status: statuses.shift(), commit: { id: SHA } });
    };
    const logs: string[] = [];
    const r = await deployCommit({ key: "SECRET-API-KEY", serviceId: "srv-abc12345", sha: SHA, fetchImpl, pollMs: 1, log: (m: string) => logs.push(m) });
    expect(r).toEqual({ id: "dep-1", status: "live" });
    expect(calls[0].url).toBe("https://api.render.com/v1/services/srv-abc12345/deploys");
    expect(JSON.parse(calls[0].init.body)).toEqual({ commitId: SHA, clearCache: "do_not_clear" });
    expect(calls[0].init.headers.Authorization).toBe("Bearer SECRET-API-KEY");
    expect(calls.slice(1).every((c) => c.url.endsWith("/deploys/dep-1"))).toBe(true);
    expect(logs.join(" ")).not.toContain("SECRET-API-KEY");
  });
  it("fails on a different commit, a refused request, a failed or cancelled deploy, and bad input", async () => {
    const { deployCommit } = await load(".github/scripts/deploy-render.mjs");
    const base = { key: "k", serviceId: "srv-abc12345", sha: SHA, pollMs: 1, log: () => undefined };
    await expect(deployCommit({ ...base, fetchImpl: async () => reply({ id: "d", status: "created", commit: { id: "e".repeat(40) } }) })).rejects.toThrow(/instead of the requested/);
    await expect(deployCommit({ ...base, fetchImpl: async () => reply({}, 401) })).rejects.toThrow(/HTTP 401/);
    await expect(deployCommit({ ...base, fetchImpl: async () => reply({ status: "created" }) })).rejects.toThrow(/deploy id/);
    for (const bad of ["build_failed", "update_failed", "canceled", "deactivated", "pre_deploy_failed"]) {
      const seq = ["created"];
      await expect(deployCommit({ ...base, fetchImpl: async (_u: string, i: any) => (i.method === "POST" ? reply({ id: "d", status: seq[0], commit: { id: SHA } }) : reply({ status: bad, commit: { id: SHA } })) })).rejects.toThrow(new RegExp(bad));
    }
    await expect(deployCommit({ ...base, sha: "main", fetchImpl: async () => reply({}) })).rejects.toThrow(/40-character/);
    await expect(deployCommit({ ...base, key: "", fetchImpl: async () => reply({}) })).rejects.toThrow(/RENDER_API_KEY/);
    await expect(deployCommit({ ...base, serviceId: "x y", fetchImpl: async () => reply({}) })).rejects.toThrow(/RENDER_SERVICE_ID/);
    await expect(deployCommit({ ...base, timeoutMs: 5, fetchImpl: async (_u: string, i: any) => (i.method === "POST" ? reply({ id: "d", status: "created", commit: { id: SHA } }) : reply({ status: "build_in_progress", commit: { id: SHA } })) })).rejects.toThrow(/Timed out/);
  });
});

describe("workflow definitions", () => {
  const ci = fs.readFileSync(path.join(APP, ".github", "workflows", "ci.yml"), "utf8");
  const release = fs.readFileSync(path.join(APP, ".github", "workflows", "release.yml"), "utf8");
  const lint = (t: string) => t.split("\n").forEach((l, i) => { expect(l.includes("\t"), `tab on line ${i + 1}`).toBe(false); expect(/^( *)/.exec(l)![1].length % 2, `odd indent on line ${i + 1}`).toBe(0); });
  it("are structurally sane (no tabs, two-space indentation, required keys)", () => {
    lint(ci); lint(release);
    for (const t of [ci, release]) { expect(t).toMatch(/^name: /m); expect(t).toMatch(/^on:/m); expect(t).toMatch(/^jobs:/m); expect(t).toMatch(/^permissions:\n  contents: read/m); }
  });
  it("CI runs for pull requests and master pushes only, with no secrets and no private content", () => {
    expect(ci).toMatch(/on:\n  pull_request:\n  push:\n    branches: \[master\]/);
    expect(ci).not.toMatch(/secrets\./);
    expect(ci).not.toMatch(/pull_request_target/);
    expect(ci).not.toMatch(/CONTENT_REPO|RENDER_/);
    expect(ci).toMatch(/npm ci --prefix server/);
    for (const step of ["npm run typecheck", "npm run validate:sample", "npm test --prefix server", "npm test --prefix client", "npm run build"]) expect(ci).toContain(step);
  });
  it("the release workflow triggers only on version tags, verifies the commit, serialises deployments and deploys the exact SHA", () => {
    expect(release).toMatch(/on:\n  push:\n    tags:\n      - "v\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+"/);
    expect(release).not.toMatch(/branches:|pull_request/);
    expect(release).toMatch(/concurrency:\n  group: production-deploy\n  cancel-in-progress: false/);
    expect(release).toContain("verify-release.mjs");
    expect(release).toMatch(/fetch-depth: 0/);
    expect(release).toMatch(/deploy:\n    needs: verify/);
    expect(release).toMatch(/environment: production/);
    expect(release).toMatch(/ref: \$\{\{ needs\.verify\.outputs\.sha \}\}/);
    expect(release).toMatch(/COMMIT_SHA: \$\{\{ needs\.verify\.outputs\.sha \}\}/);
  });
  it("deployment secrets appear only in the deploy job's single step", () => {
    const [beforeDeploy] = release.split("\n  deploy:\n");
    expect(beforeDeploy).not.toMatch(/secrets\./);
    expect((release.match(/secrets\./g) ?? []).length).toBe(2); // RENDER_API_KEY and RENDER_SERVICE_ID, nothing else
  });
  it("the Render blueprint disables auto-deploys and keeps secrets out of the file", () => {
    const y = fs.readFileSync(path.join(APP, "render.yaml"), "utf8");
    expect(y).toMatch(/autoDeployTrigger: off/);
    expect(y).toMatch(/runtime: node/);
    expect(y).not.toMatch(/dockerfile|runtime: docker/i);
    for (const k of ["CONTENT_REPO_TOKEN", "MONGODB_URI", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "GROQ_API_KEY", "APP_ORIGIN"]) expect(y, k).toMatch(new RegExp(`key: ${k}\\n\\s+sync: false`));
    expect(y).not.toMatch(/mongodb\+srv|gsk_|ghp_|github_pat_/);
  });
});
