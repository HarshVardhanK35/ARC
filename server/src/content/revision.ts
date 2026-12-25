// Revision section of a lesson (decision D7). In the lesson Markdown: exactly one H2 "Revision" at the end with the H3 sections
// "Key concepts", "Important syntax", "Common mistakes" and "Recall questions" in that order. Recall questions are 3 to 8 numbered
// items, each "**Q:** question" followed by "**A:** answer" (the answer paragraph may be indented). The learner-facing renderer is the
// same safe Markdown view as lessons (no raw HTML, no images).
export interface RevisionContent {
  keyConcepts: string;
  syntax: string;
  mistakes: string;
  questions: { q: string; a: string }[];
}

const SECTIONS = ["Key concepts", "Important syntax", "Common mistakes", "Recall questions"] as const;
export const MIN_QUESTIONS = 3;
export const MAX_QUESTIONS = 8;

export type RevisionExtract = { ok: true; content: RevisionContent } | { ok: false; missing: boolean; error: string };

const stripFences = (lines: string[]) => {
  // Headings inside fenced code blocks must not be read as headings.
  let fence = false;
  return lines.map((l) => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    return { l, heading: !fence && !/^\s*(```|~~~)/.test(l) };
  });
};

export function extractRevision(markdown: string): RevisionExtract {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const marked = stripFences(lines);
  const h2 = marked.map((m, i) => (m.heading && /^## +(.+?)\s*$/.test(m.l) ? i : -1)).filter((i) => i >= 0);
  const revIdx = h2.filter((i) => /^## +Revision\s*$/.test(lines[i]));
  if (revIdx.length === 0) return { ok: false, missing: true, error: 'no "## Revision" section' };
  if (revIdx.length > 1) return { ok: false, missing: false, error: 'more than one "## Revision" section' };
  const start = revIdx[0];
  const next = h2.find((i) => i > start);
  if (next !== undefined) return { ok: false, missing: false, error: 'the "## Revision" section must be the last H2 of the lesson' };
  const body = lines.slice(start + 1);
  const mb = marked.slice(start + 1);
  const h3 = mb.map((m, i) => (m.heading && /^### +(.+?)\s*$/.test(m.l) ? i : -1)).filter((i) => i >= 0);
  const names = h3.map((i) => body[i].replace(/^### +/, "").trim());
  if (names.length !== SECTIONS.length || names.some((n, i) => n !== SECTIONS[i])) return { ok: false, missing: false, error: `the Revision section needs exactly these H3 sections in order: ${SECTIONS.join(", ")}` };
  const part = (k: number) => body.slice(h3[k] + 1, k + 1 < h3.length ? h3[k + 1] : body.length).join("\n").trim();
  const [keyConcepts, syntax, mistakes, recall] = [part(0), part(1), part(2), part(3)];
  for (const [name, text] of [["Key concepts", keyConcepts], ["Important syntax", syntax], ["Common mistakes", mistakes]] as const) if (!text) return { ok: false, missing: false, error: `the "${name}" section is empty` };

  const items = recall.split(/^\s*\d+\.\s+/m).slice(1);
  if (items.length < MIN_QUESTIONS || items.length > MAX_QUESTIONS) return { ok: false, missing: false, error: `Recall questions needs ${MIN_QUESTIONS} to ${MAX_QUESTIONS} numbered items (found ${items.length})` };
  const questions: { q: string; a: string }[] = [];
  for (const [n, raw] of items.entries()) {
    const qi = raw.indexOf("**Q:**");
    const ai = raw.indexOf("**A:**");
    if (qi !== 0 || ai < 0) return { ok: false, missing: false, error: `recall question ${n + 1} must start with **Q:** and contain **A:**` };
    const q = raw.slice(6, ai).trim();
    const a = raw.slice(ai + 6).split("\n").map((l) => l.replace(/^ {1,4}/, "")).join("\n").trim();
    if (!q || !a) return { ok: false, missing: false, error: `recall question ${n + 1} needs both a question and an answer` };
    questions.push({ q, a });
  }
  return { ok: true, content: { keyConcepts, syntax, mistakes, questions } };
}
