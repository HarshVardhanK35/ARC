import "dotenv/config";
import mongoose from "mongoose";
import { formatReport } from "../src/ai/usageReport";
import { AiRequestLog, type AiRequestLogLean } from "../src/models/AiRequestLog";

// Usage: npm run ai:usage [-- --recent 20] [-- --days 7]. Read-only: reads request records from the database in MONGODB_URI.
// Prints measurements only (no prompts, learner text, replies or keys exist in these records).
const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

(async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.log("MONGODB_URI is not set in server/.env");
    process.exit(1);
  }
  await mongoose.connect(uri);
  const since = new Date(Date.now() - arg("days", 3650) * 86_400_000);
  const rows = await AiRequestLog.find({ createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(5000).lean<AiRequestLogLean[]>();
  if (!rows.length) console.log("No AI request records yet. They are written for each Groq call made after this feature was added.");
  else for (const l of formatReport(rows, arg("recent", 20))) console.log(l);
  await mongoose.disconnect();
})().catch((e) => {
  console.error("ai:usage failed:", e?.message ?? e);
  process.exit(1);
});
