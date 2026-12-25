import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config/env";
import { connectDb } from "./config/db";
import { createApp } from "./app";
import { createCatalogStore } from "./content/store";
import { createGroqClient } from "./ai/groq";

const config = loadConfig();
if (config.nodeEnv === "production" && config.contentSource === "sample") throw new Error("Production must use the private content");
// The whole release must validate before the API starts; a bad import never serves partial content.
const catalog = createCatalogStore(config.contentDir);
const imported = catalog.reload();
// Which content release this process serves (the private content commit recorded by the build, when present): names only, never credentials.
try {
  const info = JSON.parse(fs.readFileSync(path.join(config.contentDir, "..", "content-build-info.json"), "utf8")) as { contentRepo?: string; contentCommit?: string };
  console.log(`content: ${info.contentRepo ?? "unknown"}@${String(info.contentCommit ?? "unknown").slice(0, 12)}`);
} catch {
  console.log(`content: ${config.contentSource} ${imported.ok ? imported.snapshot?.contentVersion : ""}`);
}
for (const w of imported.warnings) console.warn(`content warning: ${w}`);
if (!imported.ok) {
  console.error("Content catalog is invalid:");
  for (const e of imported.errors) console.error(`  - ${e}`);
  process.exit(1);
}
// The AI coach needs both a key and a model; without them practice still works and the coach answers 503.
const ai = config.ai.enabled ? createGroqClient({ apiKey: config.ai.apiKey as string, model: config.ai.model, baseUrl: config.ai.baseUrl }) : undefined;
if (!config.ai.enabled) console.warn("AI coach disabled: set GROQ_API_KEY in server/.env (run npm run ai:check), then choose a model in Settings");
const app = createApp(config, { catalog, ai });

connectDb(config.mongodbUri)
  .then(() => {
    app.listen(config.port, () => console.log(`ARC API listening on :${config.port}`));
  })
  .catch(() => {
    console.error("Failed to connect to MongoDB");
    process.exit(1);
  });
