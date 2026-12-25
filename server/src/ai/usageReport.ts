import type { AiRequestLogLean } from "../models/AiRequestLog";

// Read-only summary of AiRequestLog rows. Averages and sums use ONLY requests where the provider reported that value
// ("measured"); unreported values are shown as n/a and are never treated as zero.
type Field = "promptTokens" | "completionTokens" | "reasoningTokens" | "totalTokens";
const FIELDS: Field[] = ["promptTokens", "completionTokens", "reasoningTokens", "totalTokens"];

export interface ModelSummary {
  model: string;
  requests: number;
  byStatus: Record<string, number>;
  retries: number;
  stats: Record<Field, { measured: number; unavailable: number; sum: number | null; avg: number | null }>;
}

export function summarizeByModel(rows: AiRequestLogLean[]): ModelSummary[] {
  const by = new Map<string, AiRequestLogLean[]>();
  for (const r of rows) by.set(r.model, [...(by.get(r.model) ?? []), r]);
  return [...by.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([model, list]) => {
    const byStatus: Record<string, number> = {};
    for (const r of list) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    const stats = {} as ModelSummary["stats"];
    for (const f of FIELDS) {
      const vals = list.map((r) => r[f]).filter((v): v is number => typeof v === "number");
      const sum = vals.reduce((a, b) => a + b, 0);
      stats[f] = { measured: vals.length, unavailable: list.length - vals.length, sum: vals.length ? sum : null, avg: vals.length ? Math.round((sum / vals.length) * 10) / 10 : null };
    }
    return { model, requests: list.length, byStatus, retries: list.filter((r) => r.retry).length, stats };
  });
}

const n = (v: number | null) => (v === null ? "n/a" : String(v));

export function formatReport(rows: AiRequestLogLean[], recent: number): string[] {
  const out: string[] = [];
  const shown = [...rows].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, recent);
  out.push(`Recent requests (${shown.length} of ${rows.length}); n/a = not reported by the provider`);
  out.push("time (UTC)           model                          status           retry  prompt  compl  reason  total  ms");
  for (const r of shown) {
    out.push([new Date(r.createdAt).toISOString().slice(0, 19).replace("T", " "), r.model.padEnd(30).slice(0, 30), r.status.padEnd(16), String(r.retry).padEnd(6), n(r.promptTokens).padStart(6), n(r.completionTokens).padStart(6), n(r.reasoningTokens).padStart(7), n(r.totalTokens).padStart(6), n(r.durationMs).padStart(5)].join(" "));
  }
  out.push("", "By model (averages and sums cover measured requests only)");
  for (const m of summarizeByModel(rows)) {
    out.push(`${m.model}: ${m.requests} requests (${Object.entries(m.byStatus).map(([k, v]) => `${k} ${v}`).join(", ")}; retries ${m.retries})`);
    for (const f of FIELDS) {
      const s = m.stats[f];
      out.push(`  ${f.replace("Tokens", " tokens").padEnd(18)} measured ${s.measured}, unavailable ${s.unavailable}, sum ${n(s.sum)}, avg ${n(s.avg)}`);
    }
  }
  out.push("", "Reasoning tokens are informational: they are already included in completion tokens and are not added to them.");
  return out;
}
