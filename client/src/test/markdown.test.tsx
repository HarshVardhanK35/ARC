import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MarkdownView, { safeUrl, withoutDuplicateTitle } from "../components/lesson/MarkdownView";

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "execCommand");
});

const view = (source: string) => render(<MarkdownView source={source} />);

describe("Markdown rendering", () => {
  it("renders headings, paragraphs, lists, tables and links", () => {
    const { container } = view(
      ["# Title", "", "Some `inline` text with a [link](https://developer.mozilla.org/).", "", "- one", "- two", "", "1. first", "2. second", "", "| a | b |", "|---|---|", "| 1 | 2 |"].join("\n")
    );
    expect(screen.getByRole("heading", { level: 2, name: "Title" })).toBeInTheDocument(); // a lesson never adds a second h1
    expect(container.querySelectorAll("ul li")).toHaveLength(2);
    expect(container.querySelectorAll("ol li")).toHaveLength(2);
    expect(container.querySelector("code")).toHaveTextContent("inline");
    const table = screen.getByRole("region", { name: "Table" });
    expect(table).toHaveAttribute("tabindex", "0");
    expect(within(table).getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "link" })).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: "link" })).toHaveAttribute("target", "_blank");
  });

  it("never adds a second h1: drops a repeated page title and demotes other h1s", () => {
    const { container } = render(<MarkdownView source={"# Page title\n\nIntro\n\n# Another\n\n## Section"} pageTitle="Page Title" />);
    expect(container.querySelectorAll("h1")).toHaveLength(0);
    expect(screen.queryByRole("heading", { name: "Page title" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Another" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Section" })).toBeInTheDocument();
    expect(withoutDuplicateTitle("# Different\nbody", "Page")).toBe("# Different\nbody");
  });

  it("keeps in-page anchors in the same tab", () => {
    view("[jump](#section)");
    const a = screen.getByRole("link", { name: "jump" });
    expect(a).toHaveAttribute("href", "#section");
    expect(a).not.toHaveAttribute("target");
  });
});

describe("unsafe content", () => {
  const hostile = [
    "<script>window.__pwn = 1</script>",
    '<img src="x" onerror="window.__pwn = 2">',
    '<a href="javascript:window.__pwn = 3">raw</a>',
    "<iframe src=\"https://evil.example\"></iframe>",
    "[js](javascript:alert(1))",
    "[js2]( javascript:alert(1))",
    "[tab](java\tscript:alert(1))",
    "[data](data:text/html;base64,PHNjcmlwdD4=)",
    "[vb](vbscript:msgbox(1))",
    "[proto](//evil.example/x)",
    "![pixel](https://tracker.example/p.png)",
  ].join("\n\n");

  it("never produces script, iframe, image or event-handler elements and drops unsafe URLs", () => {
    const { container } = view(hostile);
    expect(container.querySelector("script, iframe, img, [onerror], [onclick]")).toBeNull();
    for (const a of Array.from(container.querySelectorAll("a"))) {
      const href = a.getAttribute("href");
      expect(href === null || /^(https?:\/\/|mailto:|#)/i.test(href)).toBe(true);
    }
    expect(container.querySelector('a[href^="javascript" i], a[href^="data" i], a[href^="vbscript" i], a[href^="//"]')).toBeNull();
    expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined();
    expect(screen.getByText("[image: pixel]")).toBeInTheDocument();
  });

  it("safeUrl is an allow-list", () => {
    for (const ok of ["https://a.example/x", "http://a.example", "mailto:a@b.example", "#top"]) expect(safeUrl(ok)).toBe(ok);
    for (const bad of ["javascript:alert(1)", " https://a.example", "data:text/plain,x", "//a.example", "/relative", "file:///etc/passwd", "ht\ttps://a.example", ""]) expect(safeUrl(bad)).toBe("");
  });
});

describe("code blocks", () => {
  const js = "const total = 1 + 2;\nconsole.log(total);\n";
  const doc = ["```js", js.trimEnd(), "```"].join("\n");

  it("shows a language label and syntax-highlights known languages", () => {
    const { container } = view(doc);
    expect(screen.getByText("JavaScript")).toBeInTheDocument();
    expect(container.querySelector("pre code")?.className).toMatch(/language-js/);
    expect(container.querySelector(".hljs-keyword")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Copy JavaScript code" })).toBeInTheDocument();
  });

  it("labels unknown and missing languages without failing", () => {
    view(["```python", "print(1)", "```", "", "```", "plain", "```"].join("\n"));
    expect(screen.getByText("python")).toBeInTheDocument();
    expect(screen.getByText("Text")).toBeInTheDocument();
  });

  it("copies the exact raw source and confirms it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    view(doc);
    fireEvent.click(screen.getByRole("button", { name: "Copy JavaScript code" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Copy JavaScript code" })).toHaveTextContent("Copied"));
    expect(writeText).toHaveBeenCalledWith(js.trimEnd());
    expect(screen.getByRole("status")).toHaveTextContent("Code copied to clipboard");
  });

  it("reports a failed copy instead of pretending", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    Object.defineProperty(document, "execCommand", { value: () => false, configurable: true });
    view(doc);
    fireEvent.click(screen.getByRole("button", { name: "Copy JavaScript code" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Copy JavaScript code" })).toHaveTextContent("Copy failed"));
    expect(screen.getByRole("status")).toHaveTextContent("Could not copy the code");
  });

  it("keeps long code lines and wide tables inside their own scroll containers", () => {
    const long = "x".repeat(400);
    const cols = Array.from({ length: 14 }, (_, i) => `column ${i}`);
    const { container } = view(["```js", `const s = "${long}";`, "```", "", `| ${cols.join(" | ")} |`, `|${cols.map(() => "---").join("|")}|`, `| ${cols.map((_, i) => i).join(" | ")} |`].join("\n"));
    expect(container.querySelector(".arc-code pre")?.textContent).toContain(long);
    expect(container.querySelector(".arc-table table")).not.toBeNull();
    // jsdom has no layout; the actual overflow behaviour is checked in a real browser (see PROGRESS.md).
  });
});
