import { lazy, Suspense } from "react";

// The shared safe Markdown renderer (lazy, same boundary as lessons).
const MarkdownView = lazy(() => import("../lesson/MarkdownView"));

export function Md({ source, title }: { source: string; title: string }) {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-arc-text-muted">Loading…</p>}>
      <MarkdownView source={source} pageTitle={title} />
    </Suspense>
  );
}

// A code fence longer than any backtick run inside the code, so starter code can never break out of its block.
export function fenced(code: string, lang = "javascript"): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((m) => m.length));
  const f = "`".repeat(longest + 1);
  return `${f}${lang}\n${code}\n${f}`;
}
