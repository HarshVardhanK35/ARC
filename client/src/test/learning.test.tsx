import { configure, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app/App";
import { AuthProvider } from "../context/AuthContext";
import { FocusProvider } from "../context/FocusContext";
import type { Curriculum, Lesson } from "../lib/content";
import { DESKTOP, MOBILE, TABLET, setViewport } from "./viewport";

// The Markdown renderer is a lazy chunk; warm it once so cold module transforms under load do not trip the default 1 s waits.
beforeAll(async () => {
  configure({ asyncUtilTimeout: 3000 });
  await import("../components/lesson/MarkdownView");
}, 60_000);

type Reply = { status: number; body: unknown };
let routes: Record<string, Reply[]>;
let calls: string[];

beforeEach(() => {
  localStorage.clear();
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      const path = url.replace("/api/v1", "");
      const list = routes[path] ?? [{ status: 404, body: { error: { code: "not_found", message: "Not found", requestId: "r" } } }];
      const r = list.length > 1 ? list.shift()! : list[0];
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const me: Reply = { status: 200, body: { user: { id: "1", email: "me@example.test" } } };
const lesson = (over: Partial<Lesson> = {}): Lesson => ({
  contentVersion: "v",
  skill: { id: "js", title: "JavaScript" },
  topic: { id: "js.fx", title: "Values and variables", importance: "optional", fixture: true, estimatedLearningMinutes: 10, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false },
  markdown: "# Values and variables\n\nBody text.\n\n```js\nlet a = 1;\n```\n",
  navigation: { previous: { id: "js.a", title: "Earlier lesson" }, next: { id: "js.z", title: "Later lesson" } },
  ...over,
});
const curriculum = (topics = true): Curriculum => ({
  schemaVersion: 1,
  contentVersion: "v",
  categories: [{ id: "core", title: "Core", order: 0 }],
  skills: [
    {
      id: "js", categoryId: "core", title: "JavaScript", priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: [], order: 1, outline: [],
      availability: { status: "outline-only", publishedTopics: 0 },
      topics: topics ? [{ id: "js.fx", title: "Values and variables", importance: "optional", order: 1, fixture: true, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false }] : [],
    },
  ],
});

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider><FocusProvider><AppRoutes /></FocusProvider></AuthProvider>
    </MemoryRouter>
  );

describe("Learning: lesson page", () => {
  it("fetches and renders a lesson with its fixture notice, highlighted code and previous/next links", async () => {
    routes = { "/auth/me": [me], "/topics/js.fx/lesson": [{ status: 200, body: lesson() }] };
    renderAt("/learning/js/js.fx");
    expect(await screen.findByRole("heading", { level: 1, name: "Values and variables" })).toBeInTheDocument();
    const article = await screen.findByRole("article", { name: "Values and variables" });
    expect(await within(article).findByText("Body text.")).toBeInTheDocument();
    expect(await within(article).findByText("JavaScript")).toBeInTheDocument();
    expect(screen.getByText(/Fixture lesson — it verifies the content pipeline/)).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Lesson navigation" });
    expect(within(nav).getByRole("link", { name: /Earlier lesson/ })).toHaveAttribute("href", "/learning/js/js.a");
    expect(within(nav).getByRole("link", { name: /Later lesson/ })).toHaveAttribute("href", "/learning/js/js.z");
    expect(calls).toContain("/api/v1/topics/js.fx/lesson");
  });

  it("shows a not-available state for a missing lesson and for a skill/topic mismatch", async () => {
    routes = { "/auth/me": [me] };
    const a = renderAt("/learning/js/js.missing");
    expect(await screen.findByRole("heading", { name: "Lesson not available" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the curriculum" })).toHaveAttribute("href", "/curriculum");
    a.unmount();
    routes = { "/auth/me": [me], "/topics/js.fx/lesson": [{ status: 200, body: lesson() }] };
    renderAt("/learning/react/js.fx");
    expect(await screen.findByRole("heading", { name: "Lesson not available" })).toBeInTheDocument();
  });

  it("shows an error with Retry and recovers", async () => {
    routes = {
      "/auth/me": [me],
      "/topics/js.fx/lesson": [
        { status: 500, body: { error: { code: "server_error", message: "Something went wrong", requestId: "r" } } },
        { status: 200, body: lesson() },
      ],
    };
    renderAt("/learning/js/js.fx");
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Values and variables" })).toBeInTheDocument();
  });

  it("subtopic lessons are not available in this phase", async () => {
    routes = { "/auth/me": [me] };
    renderAt("/learning/js/js.fx/sub");
    expect(await screen.findByText("Subtopic lessons are not available yet.")).toBeInTheDocument();
  });
});

describe("Learning: index", () => {
  it("lists published lessons, flagging fixtures", async () => {
    routes = { "/auth/me": [me], "/curriculum": [{ status: 200, body: curriculum() }] };
    renderAt("/learning");
    const link = await screen.findByRole("link", { name: /Values and variables/ });
    expect(link).toHaveAttribute("href", "/learning/js/js.fx");
    expect(screen.getByText("Fixture — not syllabus content")).toBeInTheDocument();
  });

  it("shows an honest empty state when nothing is published", async () => {
    routes = { "/auth/me": [me], "/curriculum": [{ status: 200, body: curriculum(false) }] };
    renderAt("/learning");
    expect(await screen.findByRole("heading", { name: "No lessons published yet" })).toBeInTheDocument();
  });
});

const shellNavs = () => screen.queryAllByRole("navigation").filter((n) => n.getAttribute("aria-label") !== "Lesson navigation");

describe("Curriculum to lesson navigation and focus mode", () => {
  it("opens a lesson from the curriculum list", async () => {
    routes = {
      "/auth/me": [me],
      "/curriculum": [{ status: 200, body: curriculum() }],
      "/topics/js.fx/lesson": [{ status: 200, body: lesson() }],
    };
    renderAt("/curriculum");
    await userEvent.click(await screen.findByRole("button", { name: "JavaScript" }));
    await userEvent.click(await screen.findByRole("link", { name: "Values and variables" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Values and variables" })).toBeInTheDocument();
  });

  it.each([["desktop", DESKTOP], ["tablet", TABLET], ["mobile", MOBILE]] as const)("focus mode works on a lesson and Esc exits it (%s)", async (_n, w) => {
    setViewport(w);
    routes = { "/auth/me": [me], "/topics/js.fx/lesson": [{ status: 200, body: lesson() }] };
    renderAt("/learning/js/js.fx");
    await screen.findByRole("heading", { level: 1, name: "Values and variables" });
    await userEvent.click((await screen.findAllByRole("button", { name: /focus mode/i }))[0]);
    expect(shellNavs()).toEqual([]); // shell navigation is hidden, the lesson (and its own previous/next links) stay
    expect(screen.getByRole("heading", { level: 1, name: "Values and variables" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: w === MOBILE ? "Exit" : "Exit focus mode" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: w === MOBILE ? "Exit" : "Exit focus mode" })).not.toBeInTheDocument();
    expect(shellNavs().length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { level: 1, name: "Values and variables" })).toBeInTheDocument();
  });
});
