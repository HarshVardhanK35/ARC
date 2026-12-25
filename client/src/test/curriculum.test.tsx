import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Curriculum from "../pages/Curriculum";
import type { Curriculum as Data, CurriculumSkill } from "../lib/content";

let responses: { status: number; body: unknown }[];
let calls: string[];
let progressBody: unknown = { today: "2026-12-23", activeSkillId: null, skills: [], overall: { skillsCompleted: 0, skillsTotal: 0, itemsDone: 0, itemsTotal: 0 } };

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/progress")) return new Response(JSON.stringify(progressBody), { status: 200, headers: { "Content-Type": "application/json" } });
      calls.push(url);
      const r = responses.length > 1 ? responses.shift()! : responses[0];
      return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const skill = (over: Partial<CurriculumSkill> & { id: string; order: number }): CurriculumSkill => ({
  categoryId: "core",
  title: over.id.toUpperCase(),
  priority: "P0",
  targetProficiency: "advanced",
  prerequisiteSkillIds: [],
  outline: [],
  availability: { status: "outline-only", publishedTopics: 0 },
  topics: [],
  ...over,
});

const data = (): Data => ({
  schemaVersion: 1,
  contentVersion: "v-test",
  categories: [
    { id: "core", title: "Sample frontend", order: 0 },
    { id: "tools", title: "Sample tooling", order: 1 },
  ],
  skills: [
    skill({
      id: "js",
      order: 1,
      title: "JavaScript",
      outline: ["Language foundations", "Async"],
      availability: { status: "available", publishedTopics: 1 },
      topics: [
        { id: "js.real", title: "Real lesson", importance: "essential", order: 1, fixture: false, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false },
        { id: "js.fx", title: "Fixture lesson", importance: "optional", order: 2, fixture: true, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false },
      ],
    }),
    skill({ id: "ts", order: 2, title: "TypeScript", prerequisiteSkillIds: ["js"], targetProficiency: "intermediate" }),
    skill({ id: "git", order: 3, title: "Git", categoryId: "tools", priority: "P1", targetProficiency: "fundamental" }),
  ],
});

const renderPage = () =>
  render(
    <MemoryRouter>
      <Curriculum />
    </MemoryRouter>
  );

describe("Curriculum page", () => {
  it("shows a loading state, then categories and skills with priority, proficiency, prerequisites and availability", async () => {
    responses = [{ status: 200, body: data() }];
    renderPage();
    expect(screen.getByRole("status")).toHaveTextContent("Loading curriculum");
    expect(await screen.findByRole("heading", { level: 2, name: /Sample frontend/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /Sample tooling/ })).toBeInTheDocument();
    expect(calls).toEqual(["/api/v1/curriculum"]);

    const summary = screen.getByLabelText("Catalog summary");
    expect(summary).toHaveTextContent("3 skills · 2 P0 · 1 P1 · 0 P2 · 1 with published lessons · catalog v-test");

    const ts = document.getElementById("skill-ts")!;
    expect(within(ts).getByText("P0")).toBeInTheDocument();
    expect(within(ts).getByText("Intermediate")).toBeInTheDocument();
    expect(within(ts).getByText(/Outline only/)).toBeInTheDocument();
    expect(within(ts).getByRole("link", { name: "JavaScript" })).toHaveAttribute("href", "#skill-js");

    const js = document.getElementById("skill-js")!;
    expect(within(js).getByText("Lessons available · 1")).toBeInTheDocument();
    expect(within(js).getByText("none")).toBeInTheDocument();
    expect(within(js).getByRole("button", { name: "JavaScript" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Target depth")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "About target depth" })).toBeInTheDocument();
    await userEvent.click(within(js).getByRole("button", { name: "JavaScript" }));
    expect(within(js).getByRole("button", { name: "JavaScript" })).toHaveAttribute("aria-expanded", "true");
    expect(within(js).getByRole("link", { name: "Real lesson" })).toHaveAttribute("href", "/learning/js/js.real");
    expect(within(js).getByRole("link", { name: "Fixture lesson" })).toHaveAttribute("href", "/learning/js/js.fx");
    expect(within(js).getAllByText("Fixture — not syllabus content")).toHaveLength(1);
    expect(within(js).getByText("Proposed coverage (not a syllabus)")).toBeInTheDocument();
    expect(within(js).getByText("Language foundations")).toBeInTheDocument();
  });

  it("never shows progress, completion or percentage metrics", async () => {
    responses = [{ status: 200, body: data() }];
    renderPage();
    await screen.findByLabelText("Catalog summary");
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/progress|complete|mastered|%/i);
  });

  it("lists every skill it is given (49 rows)", async () => {
    const many = data();
    many.skills = Array.from({ length: 49 }, (_, i) => skill({ id: `s${i + 1}`, order: i + 1 }));
    responses = [{ status: 200, body: many }];
    renderPage();
    await screen.findByLabelText("Catalog summary");
    expect(document.querySelectorAll("li[id^='skill-']")).toHaveLength(49);
    expect(screen.getByLabelText("Catalog summary")).toHaveTextContent("49 skills");
  });

  it("shows an error with Retry, and recovers on retry", async () => {
    responses = [
      { status: 500, body: { error: { code: "server_error", message: "Something went wrong", requestId: "r" } } },
      { status: 200, body: data() },
    ];
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong");
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByLabelText("Catalog summary")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("treats a malformed response as an error rather than crashing", async () => {
    responses = [{ status: 200, body: {} }];
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("unexpected response");
  });

  it("shows an empty state when the catalog has no skills", async () => {
    responses = [{ status: 200, body: { ...data(), skills: [] } }];
    renderPage();
    expect(await screen.findByRole("heading", { name: "No skills in the catalog" })).toBeInTheDocument();
  });
});
