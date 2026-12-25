import { configure, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ICON_PATHS } from "../assets/icons";
import type { Curriculum, Lesson } from "../lib/content";
import { DESKTOP, MOBILE, TABLET, setViewport } from "./viewport";
import { err, installServer, ok, renderAt } from "./practiceHelpers";

beforeAll(async () => {
  configure({ asyncUtilTimeout: 4000 });
  await import("../components/lesson/MarkdownView");
}, 60_000);
beforeEach(() => setViewport(DESKTOP));
afterEach(() => vi.unstubAllGlobals());

const topic = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Topic ${id}`, importance: "essential" as const, order: 1, fixture: false, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false, ...over });
const skill = (id: string, order: number, topics: ReturnType<typeof topic>[], pre: string[] = []) => ({
  id, categoryId: "core", title: id.toUpperCase(), priority: "P0" as const, targetProficiency: "advanced" as const, prerequisiteSkillIds: pre, order, outline: [],
  availability: { status: (topics.length ? "available" : "outline-only") as "available" | "outline-only", publishedTopics: topics.length }, topics,
});
const cur = (): Curriculum => ({
  schemaVersion: 1, contentVersion: "v", categories: [{ id: "core", title: "Core", order: 0 }, { id: "tools", title: "Tools", order: 1 }],
  skills: [skill("js", 1, [topic("js.a", { exerciseCount: 3, hasExercises: true, importance: "important" }), topic("js.b")]), { ...skill("ts", 2, [], ["js"]), categoryId: "tools" }],
});
const lesson = (over: Partial<Lesson["topic"]> = {}): Lesson => ({
  contentVersion: "v", skill: { id: "js", title: "JavaScript" },
  topic: { id: "js.a", title: "Closures", importance: "essential", fixture: false, estimatedLearningMinutes: 12, exerciseCount: 6, hasExercises: true, hasKnowledgeCheck: false, ...over },
  markdown: "# Closures\n\nBody.\n", navigation: { previous: null, next: { id: "js.b", title: "Next one" } },
});

describe("Curriculum (1B): approved decisions", () => {
  it("has Jump-to category links, importance labels, Practice links only when exercises exist, and prerequisite links to the right skill", async () => {
    installServer((m, p) => (p === "/curriculum" ? ok(cur()) : undefined));
    renderAt("/curriculum");
    const jump = await screen.findByRole("navigation", { name: "Jump to category" });
    expect(within(jump).getByRole("link", { name: "Tools" })).toHaveAttribute("href", "#cat-tools");
    const ts = document.getElementById("skill-ts")!;
    expect(within(ts).getByRole("link", { name: "JS" })).toHaveAttribute("href", "#skill-js");
    expect(within(ts).getByRole("button", { name: "TS" })).toHaveAttribute("aria-controls");
    const js = document.getElementById("skill-js")!;
    await userEvent.click(within(js).getByRole("button", { name: "JS" }));
    expect(within(js).getByText("Important")).toBeInTheDocument();
    expect(within(js).getByText("Essential")).toBeInTheDocument();
    expect(within(js).queryByText("Core")).not.toBeInTheDocument();
    const links = within(js).getAllByRole("link", { name: /Practice this topic/ });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent("Practice this topic (3)");
    expect(links[0]).toHaveAttribute("href", "/practice?topic=js.a");
  });
  it.each([["tablet", TABLET], ["mobile", MOBILE]] as const)("renders and discloses rows on %s", async (_n, w) => {
    setViewport(w);
    installServer((m, p) => (p === "/curriculum" ? ok(cur()) : undefined));
    renderAt("/curriculum");
    const btn = await screen.findByRole("button", { name: "JS" });
    await userEvent.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
  });
});

describe("Learning (2B): approved decisions", () => {
  it("shows the lesson facts, estimated time and the Practice action when exercises exist", async () => {
    installServer((m, p) => (p === "/topics/js.a/lesson" ? ok(lesson()) : undefined));
    renderAt("/learning/js/js.a");
    const facts = await screen.findByRole("region", { name: "Lesson details" });
    expect(facts).toHaveTextContent("12 minutes");
    expect(facts).toHaveTextContent("Essential");
    expect(screen.getByRole("link", { name: "Practice this topic (6)" })).toHaveAttribute("href", "/practice?topic=js.a");
  });
  it("hides estimated time and the Practice action when unavailable", async () => {
    installServer((m, p) => (p === "/topics/js.a/lesson" ? ok(lesson({ estimatedLearningMinutes: null, exerciseCount: 0, hasExercises: false })) : undefined));
    renderAt("/learning/js/js.a");
    const facts = await screen.findByRole("region", { name: "Lesson details" });
    expect(facts).not.toHaveTextContent("Estimated time");
    expect(screen.queryByRole("link", { name: /Practice this topic/ })).not.toBeInTheDocument();
  });
  it.each([["tablet", TABLET], ["mobile", MOBILE]] as const)("has the navigation action bar on %s", async (_n, w) => {
    setViewport(w);
    installServer((m, p) => (p === "/topics/js.a/lesson" ? ok(lesson()) : undefined));
    renderAt("/learning/js/js.a");
    const nav = await screen.findByRole("navigation", { name: "Lesson navigation" });
    expect(within(nav).getByRole("link", { name: /Next: Next one/ })).toHaveAttribute("href", "/learning/js/js.b");
    expect(within(nav).getByRole("link", { name: "Practice this topic (6)" })).toBeInTheDocument();
  });
  it("uses the approved failure wording and retries in place", async () => {
    let n = 0;
    installServer((m, p) => (p === "/topics/js.a/lesson" ? (n++ === 0 ? err(500, "server_error") : ok(lesson())) : undefined));
    renderAt("/learning/js/js.a");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Unable to load the lesson. Check your connection and try again.");
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Closures" })).toBeInTheDocument();
  });
  it("lists lessons as cards with exercise counts and skill anchors", async () => {
    installServer((m, p) => (p === "/curriculum" ? ok(cur()) : undefined));
    renderAt("/learning");
    const card = await screen.findByRole("link", { name: /Topic js.a/ });
    expect(card).toHaveTextContent("3 exercises");
    expect(screen.getByRole("link", { name: /Topic js.b/ })).toHaveTextContent("No exercises");
    expect(within(screen.getByRole("navigation", { name: "Skills with lessons" })).getByRole("link", { name: "JS" })).toHaveAttribute("href", "#learn-js");
    expect(screen.getByRole("link", { name: "Browse all 2 skills in Curriculum" })).toBeInTheDocument();
  });
});

describe("icons (D8)", () => {
  it("registers the 11 approved icons in ICON_PATHS", () => {
    for (const k of ["arrowL", "arrowR", "bulb", "clock", "copy", "filter", "info", "alert", "lock", "retry", "send"]) expect(ICON_PATHS).toHaveProperty(k);
  });
});
