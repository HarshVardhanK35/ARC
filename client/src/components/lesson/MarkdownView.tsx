import type { ComponentProps, ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import { CodeBlock } from "./CodeBlock";
import "../../styles/lesson.css";

// Only a small language set is registered; unknown languages render as plain text (ignoreMissing).
const HIGHLIGHT = { languages: { bash, css, javascript, json, typescript, xml }, detect: false, ignoreMissing: true };

// Allow-list, not a block-list: only https, http, mailto and in-page anchors survive. Anything else
// (javascript:, data:, vbscript:, file:, protocol-relative or whitespace-obfuscated schemes) loses its URL.
export function safeUrl(url: string): string {
  const u = url.trim();
  if (u !== url || /[\u0000-\u001f\u007f\s]/.test(u)) return "";
  return /^(https?:\/\/|mailto:|#)/i.test(u) ? u : "";
}

interface HastLike {
  type?: string;
  value?: string;
  tagName?: string;
  properties?: { className?: unknown };
  children?: HastLike[];
}

const textOf = (n: HastLike): string => (n.type === "text" ? (n.value ?? "") : (n.children ?? []).map(textOf).join(""));
const languageOf = (n: HastLike | undefined): string | null => {
  const cls = n?.properties?.className;
  const list = Array.isArray(cls) ? cls : typeof cls === "string" ? cls.split(" ") : [];
  const hit = list.map(String).find((c) => c.startsWith("language-"));
  return hit ? hit.slice("language-".length) : null;
};

// The page already shows the topic title as its only h1, so a lesson never adds a second one:
// a leading "# Title" that repeats the page title is dropped, and any other h1 is rendered as h2.
export function withoutDuplicateTitle(source: string, title?: string): string {
  if (!title) return source;
  const m = /^\s*# +(.+?)\s*(?:\r?\n|$)/.exec(source);
  return m && m[1].trim().toLowerCase() === title.trim().toLowerCase() ? source.slice(m[0].length) : source;
}

const components: Components = {
  h1({ children }: ComponentProps<"h1">) {
    return <h2>{children}</h2>;
  },
  pre({ node, children }: ComponentProps<"pre"> & { node?: HastLike }) {
    const code = node?.children?.find((c) => c.tagName === "code");
    return (
      <CodeBlock language={languageOf(code)} code={code ? textOf(code).replace(/\n$/, "") : ""}>
        {children}
      </CodeBlock>
    );
  },
  a({ href, children }: ComponentProps<"a">) {
    if (!href) return <span>{children}</span>;
    const external = !href.startsWith("#");
    return (
      <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
        {children}
      </a>
    );
  },
  // Remote images are not rendered (no tracking, no mixed content); the alt text is kept.
  img({ alt }: ComponentProps<"img">) {
    return alt ? <span className="arc-image-omitted">[image: {alt}]</span> : null;
  },
  table({ children }: ComponentProps<"table">) {
    return (
      <div className="arc-table" role="region" aria-label="Table" tabIndex={0}>
        <table>{children}</table>
      </div>
    );
  },
};

// Renders trusted-format Markdown safely: no raw HTML (no rehype-raw), allow-listed URLs, no images.
export default function MarkdownView({ source, pageTitle }: { source: string; pageTitle?: string }): ReactNode {
  return (
    <div className="arc-prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeHighlight, HIGHLIGHT]]} components={components} urlTransform={safeUrl}>
        {withoutDuplicateTitle(source, pageTitle)}
      </ReactMarkdown>
    </div>
  );
}
