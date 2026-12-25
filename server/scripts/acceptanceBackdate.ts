import "dotenv/config";
import mongoose from "mongoose";
import { Revision } from "../src/models/Revision";
import { addDays } from "../src/progress/ist";

// ACCEPTANCE ONLY: moves every revision's dates N days into the past so overdue and due-today states can be checked without waiting.
// Refuses to run unless the database name contains "acceptance", so real revisions can never be changed.
// Usage (works in every shell): npx tsx scripts/acceptanceBackdate.ts --days 3
// Also accepted: --days=3, a bare number, or npm run acceptance:backdate -- --days 3 (some shells drop the arguments after "--").
function readDays(): number {
  const a = process.argv.slice(2);
  const i = a.indexOf("--days");
  const eq = a.find((x) => x.startsWith("--days="));
  const raw = eq ? eq.slice(7) : i >= 0 ? a[i + 1] : a.find((x) => /^\d+$/.test(x)) ?? process.env.npm_config_days;
  return raw === undefined ? NaN : Number(raw);
}
const days = readDays();

(async () => {
  if (!Number.isInteger(days) || days < 1 || days > 60) throw new Error("Use --days N (1 to 60)");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(process.env.MONGODB_URI);
  const name = mongoose.connection.name;
  if (!/acceptance/i.test(name)) throw new Error(`Refusing to run: database "${name}" is not an acceptance database`);
  const rows = await Revision.find({}).lean<{ _id: unknown; dueDate: string; originalDueDate: string }[]>();
  for (const r of rows) await Revision.updateOne({ _id: r._id }, { $set: { dueDate: addDays(r.dueDate, -days), originalDueDate: addDays(r.originalDueDate, -days) } });
  console.log(`Moved ${rows.length} revisions ${days} day(s) back in database "${name}".`);
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
