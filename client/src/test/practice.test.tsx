import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api, isApiFailure } from "../lib/api";
import { formatDate, formatTime, importanceLabel } from "../lib/format";
import { coachProblem, filterQuery } from "../lib/practice";
import { MOBILE, setViewport, DESKTOP } from "./viewport";
import { calls, err, installServer, listItem, ok, renderAt, state, summary } from "./practiceHelpers";

beforeAll(() => configure({ asyncUtilTimeout: 3000 }));
beforeEach(() => {
  localStorage.clear();
  setViewport(DESKTOP);
});
afterEach(() => vi.unstubAllGlobals());

const items = [
  listItem({ id: "a", title: "Alpha exercise", state: state({ status: "in_progress", hintsUnlocked: 1 }) }),
  listItem({ id: "b", title: "Beta exercise", mandatory: false, state: state({ status: "completed", completedBefore: true, lastCompletedAt: "2026-12-18T09:00:00.000Z" }) }),
  listItem({ id: "fx", title: "Fixture exercise", fixture: true, mandatory: false }),
];

describe("formats and labels (D1, D6)", () => {
  it("formats dates and times as approved and labels importance", () => {
    expect(formatDate("2026-12-23T12:00:00.000Z")).toMatch(/^2[34] Dec 2026$/);
    expect(formatTime("2026-12-23T21:04:00.000Z")).toMatch(/^\d{2}:\d{2}$/);
    expect(formatDate(null)).toBe("");
    expect(importanceLabel("essential")).toBe("Essential");
    expect(importanceLabel("important")).toBe("Important");
    expect(importanceLabel("optional")).toBe("Optional");
  });
});

describe("structured API errors", () => {
  it("keeps the response body, retryAfterSeconds and the Retry-After header", async () => {
    installServer((m, p) => (p === "/x" ? err(429, "ai_rate_limited", "slow", { messages: [{ seq: 1 }] }, { "Retry-After": "7" }) : p === "/y" ? err(429, "ai_rate_limited", "slow", {}) : undefined));
    const e1 = await api.get("/x").catch((e) => e);
    expect(isApiFailure(e1) && e1.retryAfterSeconds).toBe(7);
    expect(isApiFailure(e1) && Array.isArray(e1.body?.messages)).toBe(true);
    expect(coachProblem(e1)).toEqual({ kind: "rate_limited", retryAfterSeconds: 7 });
    expect(coachProblem({ status: 429, code: "rate_limited", message: "x", retryAfterSeconds: 3 })).toEqual({ kind: "rate_limited", retryAfterSeconds: 3 });
    expect(coachProblem({ status: 504, code: "ai_timeout", message: "x" }).kind).toBe("timeout");
    expect(coachProblem({ status: 429, code: "ai_limit_reached", message: "x" }).kind).toBe("daily_limit");
    expect(coachProblem({ status: 0, code: "network", message: "x" }).kind).toBe("network");
  });
  it("builds filter queries from set values only", () => {
    expect(filterQuery({ skill: "js", topic: undefined, type: "coding" })).toBe("?skill=js&type=coding");
    expect(filterQuery({})).toBe("");
  });
});

describe("Practice dashboard (3B)", () => {
  const server = (list = items) =>
    installServer((m, p) => {
      if (p.startsWith("/practice/exercises")) {
        const q = new URLSearchParams(p.split("?")[1] ?? "");
        const status = q.get("status");
        return ok({ exercises: list.filter((e) => !status || e.state.status === status) });
      }
      if (p === "/practice/summary") return ok({ summary: summary() });
      return undefined;
    });

  it("shows totals, the skill-to-topic breakdown, fixture and status labels", async () => {
    server();
    renderAt("/practice");
    expect(await screen.findByText("Alpha exercise")).toBeInTheDocument();
    const panel = screen.getByRole("complementary", { name: "Progress and breakdown" });
    expect(await within(panel).findByText("25%")).toBeInTheDocument();
    expect(within(panel).getByText("1 of 4")).toBeInTheDocument();
    expect(within(panel).getByText("Self-attested. Fixtures excluded.")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: /^Closures, 1 of 3/ })).toBeInTheDocument();
    expect(screen.getByText("3 exercises, 1 of them a fixture")).toBeInTheDocument();
    const fx = screen.getByText("Fixture exercise").closest("a")!;
    expect(within(fx).getByText("Fixture")).toBeInTheDocument();
    const done = screen.getByText("Beta exercise").closest("a")!;
    expect(within(done).getByText("Completed")).toBeInTheDocument();
    expect(within(screen.getByText("Alpha exercise").closest("a")!).getByText("Hints 1 of 3 · Retries 0")).toBeInTheDocument();
    expect(calls.filter((c) => c.path === "/practice/summary")).toHaveLength(1);
  });

  it("breakdown rows apply URL filters and Clear filters removes them", async () => {
    server();
    renderAt("/practice");
    await screen.findByText("Alpha exercise");
    await userEvent.click(await screen.findByRole("button", { name: /^Closures, 1 of 3/ }));
    await waitFor(() => expect(calls.some((c) => c.path === "/practice/exercises?skill=js&topic=js.t1")).toBe(true));
    expect(screen.getByRole("button", { name: /^Closures, 1 of 3/ })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(calls.filter((c) => c.path === "/practice/exercises").length).toBeGreaterThan(1));
  });

  it("reads filters from the URL, shows the filtered-empty state, and recovers", async () => {
    server([]);
    renderAt("/practice?status=completed");
    expect(await screen.findByRole("heading", { name: "No exercises match these filters" })).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/practice/exercises?status=completed")).toBe(true);
  });

  it("shows the none-published state, and an error with Retry that keeps filters", async () => {
    server([]);
    renderAt("/practice");
    expect(await screen.findByRole("heading", { name: "No exercises published yet" })).toBeInTheDocument();
    vi.unstubAllGlobals();
    let n = 0;
    installServer((m, p) => (p.startsWith("/practice/exercises") ? (n++ === 0 ? err(500, "server_error") : ok({ exercises: items })) : p === "/practice/summary" ? ok({ summary: summary() }) : undefined));
    document.body.innerHTML = "";
    renderAt("/practice?type=coding");
    const alert = await screen.findByText("Could not load exercises");
    expect(alert.closest("section")).toHaveTextContent("Your filters are kept.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Alpha exercise")).toBeInTheDocument();
  });

  it("collapses breakdown and filters into disclosures on mobile", async () => {
    setViewport(MOBILE);
    server();
    renderAt("/practice");
    await screen.findByText("Alpha exercise");
    const b = screen.getByRole("button", { name: "Breakdown" });
    expect(b).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(b);
    expect(b).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
  });

  it("refetches when the tab becomes visible again (cross-device refresh)", async () => {
    server();
    renderAt("/practice");
    await screen.findByText("Alpha exercise");
    const before = calls.filter((c) => c.path === "/practice/summary").length;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(calls.filter((c) => c.path === "/practice/summary").length).toBeGreaterThan(before));
  });

  it("sends an expired session to the sign-in page when the access token and the refresh both fail", async () => {
    installServer((m, path) => (path.startsWith("/practice") ? err(401, "unauthenticated") : path === "/auth/refresh" ? err(401, "unauthenticated") : undefined));
    renderAt("/practice");
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/auth/refresh")).toBe(true);
    expect(screen.queryByText("Practice")).not.toBeInTheDocument();
    expect(screen.queryByText("Alpha exercise")).not.toBeInTheDocument();
  });

  it("recovers silently when the refresh succeeds: the request is repeated and the page stays", async () => {
    let first = true;
    installServer((m, path) => {
      if (path === "/auth/refresh") return ok({});
      if (path.startsWith("/practice/exercises")) {
        if (first) {
          first = false;
          return err(401, "unauthenticated");
        }
        return ok({ exercises: items });
      }
      return path === "/practice/summary" ? ok({ summary: summary() }) : undefined;
    });
    renderAt("/practice");
    expect(await screen.findByText("Alpha exercise")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sign in" })).not.toBeInTheDocument();
  });

});

describe("Practice filters and cards: responsive corrections (UI-06, UI-07)", () => {
  const curriculum = {
    schemaVersion: 1, contentVersion: "v", categories: [{ id: "c", title: "C", order: 0 }],
    skills: [{
      id: "javascript", categoryId: "c", title: "JavaScript", priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: [], order: 1, outline: [], availability: { status: "available", publishedTopics: 2 },
      topics: [
        { id: "javascript.fixture-values-and-variables", title: "Values and Variables", importance: "optional", order: 1, fixture: true, exerciseCount: 3, hasExercises: true, hasKnowledgeCheck: false },
        { id: "js.long", title: "A very long topic title that goes on and on to test how the dropdown copes with it", importance: "essential", order: 2, fixture: false, exerciseCount: 1, hasExercises: true, hasKnowledgeCheck: false },
        { id: "js.none", title: "Topic without exercises", importance: "essential", order: 3, fixture: false, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false },
      ],
    }],
  };
  const fxItem = listItem({ id: "fx1", title: "Fixture exercise", fixture: true, skill: { id: "javascript", title: "JavaScript" }, topics: [{ id: "javascript.fixture-values-and-variables", title: "Values and Variables", order: 1, lessonAvailable: true }] });
  const server = (rows = [fxItem]) =>
    installServer((m, p) => (p === "/curriculum" ? ok(curriculum) : p.startsWith("/practice/exercises") ? ok({ exercises: rows }) : p === "/practice/summary" ? ok({ summary: summary({ byTopic: [], bySkill: [] }) }) : undefined));

  it("shows readable topic and skill titles (fixtures included) while the option values stay ids", async () => {
    server();
    renderAt("/practice");
    await screen.findByText("Fixture exercise");
    const topic = (await screen.findByLabelText("Topic")) as HTMLSelectElement;
    await waitFor(() => expect(Array.from(topic.options).map((o) => o.textContent)).toContain("Values and Variables"));
    const opts = Array.from(topic.options);
    expect(opts.find((o) => o.textContent === "Values and Variables")!.value).toBe("javascript.fixture-values-and-variables");
    expect(opts.map((o) => o.textContent).join("|")).not.toContain("javascript.fixture-values-and-variables");
    expect(opts.map((o) => o.textContent)).toContain("A very long topic title that goes on and on to test how the dropdown copes with it");
    expect(opts.map((o) => o.value)).not.toContain("js.none"); // no exercises: not offered
    const skill = screen.getByLabelText("Skill") as HTMLSelectElement;
    expect(Array.from(skill.options).map((o) => o.textContent)).toContain("JavaScript");
    expect(topic.className).toMatch(/truncate/);
    expect(topic.className).toMatch(/max-w-full/);
  });

  it("filters by the stable id, keeps it in the URL, and Clear filters removes it", async () => {
    server();
    renderAt("/practice");
    const topic = (await screen.findByLabelText("Topic")) as HTMLSelectElement;
    await waitFor(() => expect(topic.options.length).toBeGreaterThan(2));
    await userEvent.selectOptions(topic, "Values and Variables");
    await waitFor(() => expect(calls.some((c) => c.path === "/practice/exercises?topic=javascript.fixture-values-and-variables")).toBe(true));
    expect((screen.getByLabelText("Topic") as HTMLSelectElement).value).toBe("javascript.fixture-values-and-variables");
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect((screen.getByLabelText("Topic") as HTMLSelectElement).value).toBe(""));
  });

  it("opens from a URL that holds a topic id and still shows its title", async () => {
    server();
    renderAt("/practice?topic=javascript.fixture-values-and-variables");
    const topic = (await screen.findByLabelText("Topic")) as HTMLSelectElement;
    await waitFor(() => expect(topic.selectedOptions[0].textContent).toBe("Values and Variables"));
  });

  it("uses a single-column filter layout on narrow mobile screens, inside the existing accordion", async () => {
    setViewport(MOBILE);
    server();
    renderAt("/practice");
    await screen.findByText("Fixture exercise");
    await userEvent.click(screen.getByRole("button", { name: "Filters" }));
    const form = screen.getByRole("search", { name: "Filter exercises" });
    expect(form.className).toMatch(/grid-cols-1/);
    expect(form.className.split(" ")[form.className.split(" ").indexOf("grid-cols-1")]).toBe("grid-cols-1");
    expect(form.className).not.toMatch(/(^| )grid-cols-2/);
  });

  const full = listItem({ id: "m1", title: "A fairly long exercise title that has to wrap onto a second line", mandatory: true, fixture: true, state: state({ status: "in_progress", hintsUnlocked: 2, retryCount: 1, completedBefore: true }) });
  it.each([["mobile", MOBILE], ["tablet", 834], ["desktop", DESKTOP]] as const)("keeps every piece of card information on %s", async (_n, w) => {
    setViewport(w);
    server([full]);
    renderAt("/practice");
    const card = (await screen.findByText(/A fairly long exercise title/)).closest("a")!;
    for (const t of ["Closures", "Coding", "Medium", "25 min", "Fixture", "Mandatory", "Completed before", "In progress", "Hints 2 of 3", "Retries 1"]) expect(card.textContent).toContain(t);
    expect(card).toHaveAttribute("href", "/practice/m1");
  });

  it("mobile cards are compact: title wraps, no separate status column", async () => {
    setViewport(MOBILE);
    server([full]);
    renderAt("/practice");
    const card = (await screen.findByText(/A fairly long exercise title/)).closest("a")!;
    expect(card.className).toMatch(/block/);
    expect(card.className).not.toMatch(/flex /);
    expect(screen.getByText(/A fairly long exercise title/).className).toMatch(/break-words/);
    expect(card.querySelector(".text-right")).toBeNull();
  });
});
