// Release gate: run before any production deployment. Usage: node verify-release.mjs <tag> <commit-sha>
// Verifies (1) the tag is a plain semantic version v<major>.<minor>.<patch>, (2) the tag points at exactly the commit being built,
// (3) that commit is part of the approved master history, and (4) the pinned private-content commit is a full SHA.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const TAG = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

export function verifyRelease({ tag, sha, cwd = process.cwd(), mainRef = "origin/master" }) {
  const problems = [];
  if (!TAG.test(tag ?? "")) problems.push(`"${tag}" is not a release tag (expected v<major>.<minor>.<patch>, for example v1.0.0)`);
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) problems.push("the commit SHA is not a full 40-character SHA");
  if (problems.length) return { ok: false, problems };
  let tagged = "";
  try {
    tagged = git(["rev-list", "-n", "1", `refs/tags/${tag}`], cwd);
  } catch {
    problems.push(`tag ${tag} was not found in the checkout (fetch tags)`);
  }
  if (tagged && tagged !== sha) problems.push(`tag ${tag} points at ${tagged.slice(0, 12)}, not at the commit being built (${sha.slice(0, 12)})`);
  try {
    git(["merge-base", "--is-ancestor", sha, mainRef], cwd);
  } catch {
    problems.push(`commit ${sha.slice(0, 12)} is not part of ${mainRef} history: releases must be tagged on master`);
  }
  const refFile = path.join(cwd, "content-ref.txt");
  const ref = fs.existsSync(refFile) ? fs.readFileSync(refFile, "utf8").split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#")) : "";
  if (!/^[0-9a-f]{40}$/.test(ref ?? "") || /^0{40}$/.test(ref)) problems.push("content-ref.txt must pin the private content to a full 40-character commit SHA");
  return problems.length ? { ok: false, problems } : { ok: true, problems: [], contentRef: ref };
}

if (process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("verify-release.mjs")) {
  const [tag, sha] = process.argv.slice(2);
  const r = verifyRelease({ tag, sha });
  if (!r.ok) {
    for (const p of r.problems) console.error(`release check failed: ${p}`);
    process.exit(1);
  }
  console.log(`release check passed: ${tag} -> ${sha.slice(0, 12)} (on master; content pinned to ${r.contentRef.slice(0, 12)})`);
}
