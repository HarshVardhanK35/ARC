import "dotenv/config";
import { runAiCheck } from "../src/ai/check";
import { loadConfig } from "../src/config/env";

// Usage: npm run ai:check (reads GROQ_* from server/.env). Read-only; prints no secrets.
const env = process.env;
const cfg = loadConfig({
  NODE_ENV: "test",
  MONGODB_URI: "unused",
  JWT_ACCESS_SECRET: "unused-a",
  JWT_REFRESH_SECRET: "unused-b",
  APP_ORIGIN: "http://localhost",
  GROQ_API_KEY: env.GROQ_API_KEY,
  GROQ_MODEL: env.GROQ_MODEL,
  GROQ_BASE_URL: env.GROQ_BASE_URL,
  GROQ_TIMEOUT_MS: env.GROQ_TIMEOUT_MS,
}).ai;

runAiCheck(cfg).then((r) => {
  for (const l of r.lines) console.log(l);
  process.exit(r.ok ? 0 : 1);
});
