import path from "node:path";
import { resolveContentDir } from "../src/config/env";
import { loadRelease, writeLock } from "../src/content/loader";

// Developer commands for the content release. "validate" checks the whole release against the lock; "lock" records a validated
// release (new ids and contentVersion) in release-lock.json. Neither touches the database.
const command = process.argv[2];
// --dir <path> validates or locks another content directory (for example the sample content); otherwise CONTENT_DIR, then the default resolution.
const dirArg = process.argv.indexOf("--dir") >= 0 ? process.argv[process.argv.indexOf("--dir") + 1] : undefined;
const nodeEnv = process.env.NODE_ENV === "production" ? "production" : "test"; // production never validates (or falls back to) the sample content
const dir = dirArg ? path.resolve(dirArg) : resolveContentDir({ nodeEnv, contentDir: process.env.CONTENT_DIR }).dir;

if (command !== "validate" && command !== "lock") {
  console.error("Usage: tsx scripts/content.ts <validate|lock> [--dir <content directory>]");
  process.exit(2);
}

const result = command === "lock" ? writeLock(dir) : loadRelease(dir);
for (const w of result.warnings) console.warn(`warning: ${w}`);
if (!result.ok || !result.snapshot) {
  console.error(`Content release is invalid (${result.errors.length} problem${result.errors.length === 1 ? "" : "s"}):`);
  for (const e of result.errors) console.error(`  - ${e}`);
  process.exit(1);
}
const s = result.snapshot;
const count = (r: string) => s.catalog.topics.filter((t) => t.readiness === r).length;
const fixtures = s.catalog.topics.filter((t) => t.fixture).length;
console.log(`OK contentVersion=${s.contentVersion} skills=${s.catalog.skills.length} modules=${s.catalog.modules.length} topics=${s.catalog.topics.length} draft=${count("draft")} validated=${count("validated")} published=${count("published")} (fixtures=${fixtures}) digest=${s.digest.slice(0, 12)} locked=${s.locked}`);
