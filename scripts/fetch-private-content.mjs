// Fetches the PRIVATE content repository into <app>/.private-content/content during the production build (Render).
//
// Security properties:
//  - The access token is passed to git only through environment variables (GIT_CONFIG_*), never in a URL, a command-line argument, a git
//    config file, a remote or a log line. Nothing credential-bearing is written to disk, and the .git directory is removed afterwards.
//  - The checkout lives OUTSIDE the directory that Express serves (client/dist).
//  - The exact commit is pinned (content-ref.txt or CONTENT_REF) and recorded next to the checkout for reproducibility.
// No dependencies; only Node and git. Environment:
//   CONTENT_REPO         owner/name of the private content repository (required)
//   CONTENT_REPO_TOKEN   fine-grained token, read-only, restricted to that repository (required)
//   CONTENT_REF          optional 40-character commit SHA overriding content-ref.txt
//   CONTENT_OUT          optional output directory (default <app>/.private-content)
//   CONTENT_GIT_BASE     test-only override of https://github.com
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHA = /^[0-9a-f]{40}$/;
const REPO = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

export function readRef(app = APP, override = process.env.CONTENT_REF) {
  if (override && override.trim()) return override.trim();
  const file = path.join(app, "content-ref.txt");
  if (!fs.existsSync(file)) return "";
  return fs.readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#")) ?? "";
}

export function fetchContent(env = process.env, app = APP) {
  const repo = (env.CONTENT_REPO ?? "").trim();
  const token = (env.CONTENT_REPO_TOKEN ?? "").trim();
  const ref = readRef(app, env.CONTENT_REF);
  if (!REPO.test(repo)) throw new Error("CONTENT_REPO must look like owner/name");
  if (!token) throw new Error("CONTENT_REPO_TOKEN is not set");
  if (!SHA.test(ref) || /^0{40}$/.test(ref)) throw new Error("The content commit must be a full 40-character SHA (content-ref.txt or CONTENT_REF)");
  const out = path.resolve(env.CONTENT_OUT ?? path.join(app, ".private-content"));
  const served = path.join(app, "client");
  if (out === served || out.startsWith(served + path.sep)) throw new Error("The private content must never be placed inside the client directory");
  const dir = path.join(out, "content");
  const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
  const base = (env.CONTENT_GIT_BASE ?? "https://github.com").replace(/\/+$/, "");
  const scrub = (t) => String(t ?? "").split(token).join("***").split(basic).join("***");
  const gitEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `http.${base}/.extraheader`,
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
  };
  const git = (args, cwd) => execFileSync("git", args, { cwd, env: gitEnv, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", timeout: 120_000 });
  try {
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    git(["init", "-q", "."], dir);
    git(["fetch", "-q", "--depth", "1", `${base}/${repo}.git`, ref], dir);
    git(["checkout", "-q", "--detach", "FETCH_HEAD"], dir);
    const head = git(["rev-parse", "HEAD"], dir).trim();
    if (head !== ref) throw new Error("The fetched commit does not match the pinned commit");
    fs.rmSync(path.join(dir, ".git"), { recursive: true, force: true }); // no Git metadata in the deployment artifact
    for (const f of ["catalog.json", "release-lock.json"]) if (!fs.existsSync(path.join(dir, f))) throw new Error(`The private content is missing ${f}`);
    const info = { contentRepo: repo, contentCommit: head, fetchedAt: new Date().toISOString(), appCommit: env.RENDER_GIT_COMMIT ?? env.GITHUB_SHA ?? null };
    fs.writeFileSync(path.join(out, "content-build-info.json"), JSON.stringify(info, null, 2) + "\n");
    console.log(`private content fetched: ${repo}@${head.slice(0, 12)} -> ${path.relative(app, dir) || dir}`);
    return { dir, commit: head };
  } catch (e) {
    fs.rmSync(out, { recursive: true, force: true });
    const msg = scrub(e && e.message ? e.message : e).split("\n")[0].slice(0, 200);
    const err = new Error(`Fetching the private content failed: ${msg}`);
    err.cause = undefined;
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    fetchContent();
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
