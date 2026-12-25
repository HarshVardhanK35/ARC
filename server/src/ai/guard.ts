// Best-effort reply guard. It checks what WE return to the learner before completion: replies that reproduce the reference solution
// or contain a long code block are replaced. It cannot stop a model from independently writing a correct implementation in other
// words; that part is probabilistic. Real access control is in what the model is given (see context.ts).

export const SAFE_REPLY =
  "I can't share that part of the solution yet. Tell me what you have tried so far and where it goes wrong, and I'll ask a question to help you find the next step.";

export type GuardResult = { ok: true } | { ok: false; reason: "long_code" | "solution_lines" | "solution_text" | "solution_code_line" };

const MAX_CODE_LINES = 12;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const compact = (s: string) => s.toLowerCase().replace(/\s+/g, "");

// Lines of real code in the reference solution (fenced blocks other than plain text/output) that the learner does not already have
// from the exercise itself (its requirements, starter code or unlocked hints). One of them in a reply is treated as disclosing the core.
const MIN_CODE_LINE = 12;
export function solutionCodeLines(solutionMarkdown: string, known: string): string[] {
  const seen = compact(known);
  const out: string[] = [];
  for (const m of solutionMarkdown.matchAll(/```([a-z]*)\n([\s\S]*?)```/gi)) {
    if (/^(text|txt|output|console)?$/i.test(m[1])) continue;
    for (const line of m[2].split("\n")) {
      const c = compact(line);
      if (c.length >= MIN_CODE_LINE && !c.startsWith("//") && !seen.includes(c)) out.push(c);
    }
  }
  return out;
}

export function guardReply(reply: string, solutionMarkdown: string | null, known = ""): GuardResult {
  for (const block of reply.match(/```[\s\S]*?```/g) ?? []) {
    if (block.split("\n").length - 2 > MAX_CODE_LINES) return { ok: false, reason: "long_code" };
  }
  if (!solutionMarkdown) return { ok: true };

  const flat = compact(reply);
  if (solutionCodeLines(solutionMarkdown, known).some((c) => flat.includes(c))) return { ok: false, reason: "solution_code_line" };

  const sig = solutionMarkdown
    .split("\n")
    .map((l) => norm(l.replace(/^#+\s*/, "")))
    .filter((l) => l.length >= 8 && !l.startsWith("```"));
  const text = norm(reply);
  const matched = sig.filter((l) => text.includes(l)).length;
  if (sig.length === 1 ? matched === 1 : matched >= 4 || (matched >= 2 && matched >= Math.ceil(sig.length / 2))) return { ok: false, reason: "solution_lines" };

  const a = compact(solutionMarkdown), b = compact(reply);
  const WINDOW = 60;
  for (let i = 0; i + WINDOW <= a.length; i += 15) if (b.includes(a.slice(i, i + WINDOW))) return { ok: false, reason: "solution_text" };
  return { ok: true };
}
