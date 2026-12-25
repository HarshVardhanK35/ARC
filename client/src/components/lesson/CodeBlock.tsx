import { useEffect, useRef, useState, type ReactNode } from "react";

const NAMES: Record<string, string> = {
  js: "JavaScript",
  javascript: "JavaScript",
  ts: "TypeScript",
  typescript: "TypeScript",
  json: "JSON",
  css: "CSS",
  html: "HTML",
  xml: "HTML",
  bash: "Shell",
  sh: "Shell",
  shell: "Shell",
  text: "Text",
  txt: "Text",
};

export const languageLabel = (lang: string | null) => (lang ? (NAMES[lang.toLowerCase()] ?? lang) : "Text");

// Copies to the clipboard; falls back to a hidden textarea where the async Clipboard API is unavailable.
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

type Status = "idle" | "copied" | "failed";

// Language label + Copy button above a horizontally scrollable code block. `code` is the raw source (what gets copied).
export function CodeBlock({ language, code, children }: { language: string | null; code: string; children: ReactNode }) {
  const [status, setStatus] = useState<Status>("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    const ok = await copyText(code);
    setStatus(ok ? "copied" : "failed");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus("idle"), 2000);
  };

  const name = languageLabel(language);
  return (
    <div className="arc-code" data-language={language ?? "text"}>
      <div className="arc-code-bar">
        <span className="arc-code-lang">{name}</span>
        <button type="button" className="arc-code-copy" onClick={copy} aria-label={`Copy ${name} code`}>
          {status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : "Copy"}
        </button>
        <span role="status" aria-live="polite" className="sr-only">
          {status === "copied" ? "Code copied to clipboard" : status === "failed" ? "Could not copy the code" : ""}
        </span>
      </div>
      <pre tabIndex={0} aria-label={`${name} code`}>
        {children}
      </pre>
    </div>
  );
}
