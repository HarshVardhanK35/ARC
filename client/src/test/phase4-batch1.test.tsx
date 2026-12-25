import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ICON_PATHS } from "../assets/icons";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { formatDateIst, formatDay } from "../lib/format";
import { activationText, type ExternalAssessment, type LessonProgress, type SkillProgress } from "../lib/progress";
import { render } from "@testing-library/react";
import { DESKTOP, MOBILE, TABLET, setViewport } from "./viewport";
import { calls, err, installServer, ok, renderAt } from "./practiceHelpers";

beforeAll(async () => {
  configure({ asyncUtilTimeout: 4000 });
  await import("../components/lesson/MarkdownView");
}, 60_000);
beforeEach(() => {
  localStorage.clear();
  setViewport(DESKTOP);
});
afterEach(() => vi.unstubAllGlobals());

const skill = (over: Partial<SkillProgress> & { id: string }): SkillProgress => ({
  title: over.id.toUpperCase(), status: "not_started", percent: 0, done: 0, total: 5, topicsPublished: 2, topicsTotal: 2, syllabusApproved: true, contentReady: true, completedAt: null,
  activation: { allowed: true }, pendingUpdates: 0, prerequisiteWarnings: [], ...over,
});
const overview = (skills: SkillProgress[]) => ({ today: "2026-12-23", activeSkillId: skills.find((k) => k.status === "active")?.id ?? null, skills, overall: { skillsCompleted: 0, skillsTotal: skills.length, itemsDone: 0, itemsTotal: 0 } });
const topic = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Topic ${id}`, importance: "essential", order: 1, fixture: false, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false, ...over });
const curSkill = (id: string, order: number, topics: ReturnType<typeof topic>[], over: Record<string, unknown> = {}) => ({
  id, categoryId: "c", title: id.toUpperCase(), priority: "P0", targetProficiency: "advanced", prerequisiteSkillIds: [], order, outline: [], availability: { status: topics.length ? "available" : "outline-only", publishedTopics: topics.length }, topics, ...over,
});
const curriculum = (skills: unknown[]) => ({ schemaVersion: 1, contentVersion: "v", categories: [{ id: "c", title: "C", order: 0 }], skills });
const lessonBody = (id: string, over: Record<string, unknown> = {}) => ({
  contentVersion: "v", skill: { id: "js", title: "JS" }, topic: { id, title: `Topic ${id}`, importance: "essential", fixture: false, estimatedLearningMinutes: 10, exerciseCount: 0, hasExercises: false, hasKnowledgeCheck: false, ...over },
  markdown: "# T\n\nBody.\n", navigation: { previous: null, next: null },
});
const lp = (over: Partial<LessonProgress> = {}): LessonProgress => ({
  topicId: "js.a1", fixture: false, skill: { id: "js", title: "JS", status: "active" }, state: "not_started", completedAt: null, canComplete: true, canUndo: false, reason: null, tag: null,
  revisions: { scheduled: 0, suspended: false, next: null }, prerequisiteWarnings: [], ...over,
});
const asmt = (over: Partial<ExternalAssessment> & { id: string }): ExternalAssessment => ({
  title: `Assessment ${over.id}`, provider: "Example Org", url: `https://example.com/${over.id}`, host: "example.com", required: true, scope: "topic", skill: { id: "js", title: "JS", order: 1 }, topics: [{ id: "js.a1", title: "Closures" }],
  state: "not_started", completedAt: null, canComplete: true, canUndo: false, reasonDisabled: null, pendingUpdate: false, reopened: false, ...over,
});

describe("icons and formats (Batch 1)", () => {
  it("registers the eight Phase 4 icons in ICON_PATHS", () => {
    for (const k of ["active", "cal", "jr", "moved", "pause", "plus", "reopen", "ext"]) expect(ICON_PATHS).toHaveProperty(k);
  });
  it("formats IST days and timestamps without browser time zone drift", () => {
    expect(formatDay("2026-12-24")).toBe("24 Dec 2026");
    expect(formatDay("bad")).toBe("");
    expect(formatDateIst("2026-12-31T19:00:00Z")).toBe("1 Jan 2027"); // 00:30 IST
    expect(formatDateIst("2026-12-31T18:00:00Z")).toBe("31 Dec 2026");
    expect(formatDateIst(null)).toBe("");
  });
  it("words each activation reason without guessing", () => {
    expect(activationText({ allowed: true })).toBeNull();
    expect(activationText({ allowed: false, reason: "another_skill_active", detail: { title: "JS" } })).toBe("Complete JS first");
    expect(activationText({ allowed: false, reason: "syllabus_not_approved" })).toBe("The Job Readiness syllabus for this skill is not approved yet");
    expect(activationText({ allowed: false, reason: "content_not_ready", detail: { topicsPublished: 1, topicsTotal: 18, exercisesPending: 4, assessmentsPending: 2 } })).toBe("Content is still being published: 1 of 18 topics published; 4 required exercises and 2 required assessments pending");
  });
});

describe("ConfirmDialog", () => {
  it("focuses Cancel, traps Tab, closes on Esc and returns focus to the trigger", async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();
    const { unmount } = render(
      <ConfirmDialog title="Sure?" confirmLabel="Do it" onCancel={onCancel} onConfirm={onConfirm}>
        Body text
      </ConfirmDialog>
    );
    const dialog = screen.getByRole("alertdialog", { name: "Sure?" });
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.tab();
    expect(within(dialog).getByRole("button", { name: "Do it" })).toHaveFocus();
    await userEvent.tab();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Do it" }));
    expect(onConfirm).toHaveBeenCalled();
    unmount();
    expect(trigger).toHaveFocus();
    trigger.remove();
  });
});

describe("Curriculum: activation, progress, warnings and updates", () => {
  const setup = (skills: SkillProgress[], extra?: (m: string, p: string) => ReturnType<typeof ok> | undefined) => {
    const cs = [curSkill("js", 1, [topic("js.a1")]), curSkill("react", 2, [topic("r1")], { prerequisiteSkillIds: ["js"] }), curSkill("done", 3, [topic("d1")]), curSkill("part", 4, [topic("p1")]), curSkill("noapp", 5, [])];
    installServer((m, p) => extra?.(m, p) ?? (p === "/curriculum" ? ok(curriculum(cs)) : p === "/progress" ? ok(overview(skills)) : undefined));
  };
  const open = async (id: string) => {
    const li = (await screen.findByText(id.toUpperCase(), { selector: "h3" })).closest("li")!;
    await userEvent.click(within(li).getByRole("button", { name: id.toUpperCase() }));
    return li;
  };

  it("shows each disabled activation reason as visible text linked to the button, plus partial publication", async () => {
    setup([
      skill({ id: "js", activation: { allowed: false, reason: "content_not_ready", detail: { topicsPublished: 1, topicsTotal: 18, exercisesPending: 4, assessmentsPending: 2 } }, topicsPublished: 1, topicsTotal: 18 }),
      skill({ id: "react", activation: { allowed: false, reason: "another_skill_active", detail: { title: "JS" } } }),
      skill({ id: "noapp", activation: { allowed: false, reason: "syllabus_not_approved" }, syllabusApproved: false }),
    ]);
    renderAt("/curriculum");
    const js = await open("js");
    const btn = within(js).getByRole("button", { name: "Activate skill" });
    expect(btn).toBeDisabled();
    const reasonText = "Content is still being published: 1 of 18 topics published; 4 required exercises and 2 required assessments pending";
    expect(within(js).getByText(reasonText)).toBeInTheDocument();
    expect(document.getElementById(btn.getAttribute("aria-describedby")!)).toHaveTextContent(reasonText);
    expect(within(js).getByText("Syllabus: 1 of 18 topics published")).toBeInTheDocument();
    expect(within(await open("react")).getByText("Complete JS first")).toBeInTheDocument();
    expect(within(await open("noapp")).getByText("The Job Readiness syllabus for this skill is not approved yet")).toBeInTheDocument();
  });

  it("activates an allowed skill and refreshes", async () => {
    let s = [skill({ id: "js" })];
    setup(s, (m, p) => {
      if (m === "PUT" && p === "/progress/skills/js/activate") {
        s = [skill({ id: "js", status: "active", percent: 20, done: 1 })];
        return ok({});
      }
      return p === "/progress" ? ok(overview(s)) : undefined;
    });
    renderAt("/curriculum");
    const li = await open("js");
    await userEvent.click(within(li).getByRole("button", { name: "Activate skill" }));
    expect(await within(li).findByText("Active")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT" && c.path === "/progress/skills/js/activate")).toBe(true);
    expect(within(li).getByRole("progressbar", { name: "JS progress" })).toHaveAttribute("aria-valuenow", "20");
    expect(within(li).getByText("20% · 1 of 5 required")).toBeInTheDocument();
    expect(within(li).queryByRole("button", { name: "Activate skill" })).not.toBeInTheDocument();
  });

  it("explains a conflict and refreshes without activating", async () => {
    setup([skill({ id: "js" })], (m, p) => (m === "PUT" && p.endsWith("/activate") ? err(409, "another_skill_active", "Another skill is active.", { detail: { skillId: "x", title: "X" } }) : undefined));
    renderAt("/curriculum");
    const li = await open("js");
    await userEvent.click(within(li).getByRole("button", { name: "Activate skill" }));
    expect(await within(li).findByText("Another skill is active. Refreshed")).toBeInTheDocument();
  });

  it("shows a persistent, non-dismissible prerequisite note that never disables activation", async () => {
    setup([skill({ id: "react", prerequisiteWarnings: [{ id: "js", title: "JS" }] })]);
    renderAt("/curriculum");
    const li = await open("react");
    const note = within(li).getByRole("note");
    expect(note).toHaveTextContent("Prerequisite not completed: JS. You can still study this skill.");
    expect(within(note).getByRole("link", { name: "JS" })).toHaveAttribute("href", "#skill-js");
    expect(within(note).queryByRole("button")).not.toBeInTheDocument();
    expect(within(li).getByRole("button", { name: "Activate skill" })).toBeEnabled();
  });

  it("shows completed skills with their original completion and a separate content-update count", async () => {
    setup([skill({ id: "done", status: "completed", percent: 94, done: 17, total: 18, completedAt: "2026-12-20T05:00:00Z", pendingUpdates: 1, activation: { allowed: false, reason: "already_completed" } })]);
    renderAt("/curriculum");
    const li = await open("done");
    expect(within(li).getByText("Job Readiness completed")).toBeInTheDocument();
    expect(within(li).getByText("20 Dec 2026")).toBeInTheDocument();
    expect(within(li).getByText("Original completion 100% · 17 of 18 required")).toBeInTheDocument();
    expect(within(li).getByText("1 content update pending")).toBeInTheDocument();
    expect(within(li).queryByRole("button", { name: "Activate skill" })).not.toBeInTheDocument();
  });

  it("keeps the curriculum usable when progress cannot load", async () => {
    setup([], (m, p) => (p === "/progress" ? err(500, "server_error") : undefined));
    renderAt("/curriculum");
    expect(await screen.findByText("Could not load your skill progress.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "JS" })).toBeInTheDocument();
  });
});

describe("Learning: lesson completion bar", () => {
  const server = (progress: LessonProgress, onWrite?: (m: string) => void) =>
    installServer((m, p) => {
      if (p === "/topics/js.a1/lesson") return ok(lessonBody("js.a1"));
      if (p === "/topics/js.a1/progress") return ok(progress);
      if (p === "/topics/js.a1/lesson-completion") {
        onWrite?.(m);
        return ok({ ok: true });
      }
      return undefined;
    });

  it("needs the checkbox, sends the confirmation, and refreshes", async () => {
    let current = lp();
    installServer((m, p) => {
      if (p === "/topics/js.a1/lesson") return ok(lessonBody("js.a1"));
      if (p === "/topics/js.a1/progress") return ok(current);
      if (m === "PUT" && p === "/topics/js.a1/lesson-completion") {
        current = lp({ state: "completed", canComplete: false, canUndo: true, completedAt: "2026-12-23T10:00:00Z", revisions: { scheduled: 6, suspended: false, next: "2026-12-23" } });
        return ok({ ok: true });
      }
      return undefined;
    });
    renderAt("/learning/js/js.a1");
    const bar = await screen.findByRole("region", { name: "Lesson completion" });
    const button = within(bar).getByRole("button", { name: "Mark lesson completed" });
    expect(button).toBeDisabled();
    await userEvent.click(within(bar).getByRole("checkbox", { name: "I completed this lesson" }));
    await userEvent.click(button);
    expect(await within(bar).findByText("Completed")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT" && c.path.endsWith("lesson-completion"))!.body).toEqual({ confirmed: true });
    expect(await screen.findByText("Revisions: 6 scheduled, next 23 Dec 2026")).toBeInTheDocument();
    expect(within(bar).getByText(/23 Dec 2026/)).toBeInTheDocument();
  });

  it("undoes only after the confirmation dialog, and Cancel changes nothing", async () => {
    const writes: string[] = [];
    server(lp({ state: "completed", canComplete: false, canUndo: true, completedAt: "2026-12-23T10:00:00Z", revisions: { scheduled: 6, suspended: false, next: "2026-12-24" } }), (m) => writes.push(m));
    renderAt("/learning/js/js.a1");
    const bar = await screen.findByRole("region", { name: "Lesson completion" });
    await userEvent.click(within(bar).getByRole("button", { name: "Mark as not completed" }));
    const dialog = screen.getByRole("alertdialog", { name: "Mark as not completed?" });
    expect(dialog).toHaveTextContent("Its pending revisions are suspended and come back if you complete it again. Completed revisions are kept.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(writes).toEqual([]);
    await userEvent.click(within(bar).getByRole("button", { name: "Mark as not completed" }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Mark as not completed" }));
    await waitFor(() => expect(writes).toEqual(["DELETE"]));
    expect(calls.find((c) => c.method === "DELETE")!.body).toEqual({ confirmed: true });
  });

  it("replaces the bar with an activation note (and keeps reading possible) when the skill is not active", async () => {
    server(lp({ canComplete: false, reason: "skill_not_active", skill: { id: "js", title: "JS", status: "not_started" } }));
    renderAt("/learning/js/js.a1");
    const bar = await screen.findByRole("region", { name: "Lesson completion" });
    expect(bar).toHaveTextContent("Activate JS to record completion.");
    expect(within(bar).getByRole("link", { name: "Open Curriculum" })).toHaveAttribute("href", "/curriculum");
    expect(within(bar).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText("Body.")).toBeInTheDocument();
  });

  it("has no completion bar for fixture lessons", async () => {
    installServer((m, p) => (p === "/topics/js.a1/lesson" ? ok(lessonBody("js.a1", { fixture: true })) : p === "/topics/js.a1/progress" ? ok({ topicId: "js.a1", fixture: true, skill: { id: "js", title: "JS" } }) : undefined));
    renderAt("/learning/js/js.a1");
    await screen.findByText("Body.");
    expect(screen.queryByRole("region", { name: "Lesson completion" })).not.toBeInTheDocument();
  });

  it("marks reopened and content-update lessons and shows suspended revisions and prerequisite warnings", async () => {
    server(lp({ tag: "reopened", revisions: { scheduled: 6, suspended: true, next: null }, prerequisiteWarnings: [{ id: "html", title: "HTML" }] }));
    renderAt("/learning/js/js.a1");
    expect(await screen.findByText("Revisions: suspended")).toBeInTheDocument();
    expect(screen.getByText("Reopened")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("Prerequisite not completed: HTML");
  });

  it("reports an action failure and a conflict without losing the page", async () => {
    installServer((m, p) => (p === "/topics/js.a1/lesson" ? ok(lessonBody("js.a1")) : p === "/topics/js.a1/progress" ? ok(lp()) : m === "PUT" ? err(500, "server_error", "Boom") : undefined));
    renderAt("/learning/js/js.a1");
    const bar = await screen.findByRole("region", { name: "Lesson completion" });
    await userEvent.click(within(bar).getByRole("checkbox"));
    await userEvent.click(within(bar).getByRole("button", { name: "Mark lesson completed" }));
    expect(await within(bar).findByRole("alert")).toHaveTextContent("Could not record completion. Boom");
    expect(screen.getByText("Body.")).toBeInTheDocument();
  });

  it.each([["tablet", TABLET], ["mobile", MOBILE]] as const)("keeps one flush dock with the completion bar above the navigation on %s", async (_n, w) => {
    setViewport(w);
    server(lp());
    renderAt("/learning/js/js.a1");
    const bar = await screen.findByRole("region", { name: "Lesson completion" });
    const nav = screen.getByRole("navigation", { name: "Lesson navigation" });
    expect(bar.parentElement).toBe(nav.parentElement);
    expect(bar.parentElement!.className).toMatch(/sticky/);
    expect(bar.nextElementSibling).toBe(nav);
    expect(bar.parentElement!.style.bottom).toBe(w === MOBILE ? "-24px" : "-32px");
    if (w === MOBILE) expect(within(bar).getByRole("button", { name: "Mark completed" })).toBeInTheDocument();
  });

  it("learning index shows completion glyphs, tags and persistent warnings", async () => {
    installServer((m, p) =>
      p === "/curriculum" ? ok(curriculum([curSkill("js", 1, [topic("js.a1"), topic("js.a2")], { availability: { status: "available", publishedTopics: 2 } })])) :
      p === "/progress/topics" ? ok({ topics: [{ id: "js.a1", skillId: "js", state: "completed", tag: null }, { id: "js.a2", skillId: "js", state: "undone", tag: "reopened" }] }) :
      p === "/progress" ? ok(overview([skill({ id: "js", prerequisiteWarnings: [{ id: "html", title: "HTML" }] })])) : undefined);
    renderAt("/learning");
    const a1 = (await screen.findByRole("link", { name: /Topic js.a1/ }));
    expect(a1).toHaveTextContent("Completed");
    expect(screen.getByRole("link", { name: /Topic js.a2/ })).toHaveTextContent("Reopened");
    expect(await screen.findByRole("note")).toHaveTextContent("Prerequisite not completed: HTML");
  });
});

describe("Assessments screen", () => {
  const list = [
    asmt({ id: "a1", canComplete: true }),
    asmt({ id: "a2", required: false, topics: [{ id: "js.a2", title: "Scope" }], canComplete: false, reasonDisabled: "skill_not_active", skill: { id: "react", title: "React", order: 2 } }),
    asmt({ id: "a3", scope: "skill", topics: [], canComplete: true }),
    asmt({ id: "a4", state: "completed", completedAt: "2026-12-20T05:00:00Z", canComplete: false, canUndo: true, reopened: false }),
    asmt({ id: "a5", pendingUpdate: true }),
    asmt({ id: "a6", reopened: true }),
  ];
  const server = (rows: ExternalAssessment[] = list, extra?: (m: string, p: string) => ReturnType<typeof ok> | undefined) => installServer((m, p) => extra?.(m, p) ?? (p === "/assessments" ? ok({ assessments: rows }) : undefined));

  it("groups by skill with skill-level assessments last, and shows required, optional, new and reopened tags", async () => {
    server();
    renderAt("/assessments");
    const js = await screen.findByRole("region", { name: "JS" });
    const titles = within(js).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(["Assessment a1", "Assessment a4", "Assessment a5", "Assessment a6", "Skill assessments", "Assessment a3"]);
    expect(within(js).getAllByText("Required").length).toBeGreaterThan(0);
    expect(screen.getByText("Optional")).toBeInTheDocument();
    expect(screen.getByText("New in the latest content")).toBeInTheDocument();
    expect(screen.getByText("Reopened")).toBeInTheDocument();
    expect(screen.getByText(/Completed 20 Dec 2026/)).toBeInTheDocument();
  });

  it("opens assessments safely in a new tab and shows the host", async () => {
    server([asmt({ id: "a1" })]);
    renderAt("/assessments");
    const link = await screen.findByRole("link", { name: /Open assessment: Assessment a1/ });
    expect(link).toHaveAttribute("href", "https://example.com/a1");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveTextContent("example.com");
  });

  it("explains a disabled completion with a valid, unique description per row", async () => {
    server([asmt({ id: "a1", canComplete: false, reasonDisabled: "skill_not_active" }), asmt({ id: "a2", canComplete: false, reasonDisabled: "skill_not_active", skill: { id: "react", title: "React", order: 2 } })]);
    renderAt("/assessments");
    const buttons = await screen.findAllByRole("button", { name: "I completed this" });
    expect(buttons).toHaveLength(2);
    const ids = buttons.map((b) => b.getAttribute("aria-describedby")!);
    expect(new Set(ids).size).toBe(2);
    expect(document.getElementById(ids[0])).toHaveTextContent("Activate JS to record completion");
    expect(document.getElementById(ids[1])).toHaveTextContent("Activate React to record completion");
    buttons.forEach((b) => expect(b).toBeDisabled());
  });

  it("records completion with the confirmation flag, and undoes only after the dialog", async () => {
    let rows = [asmt({ id: "a1" })];
    server(rows, (m, p) => {
      if (m === "PUT" && p === "/assessments/a1/completion") {
        rows = [asmt({ id: "a1", state: "completed", completedAt: "2026-12-23T05:00:00Z", canComplete: false, canUndo: true })];
        return ok({ ok: true });
      }
      if (m === "DELETE" && p === "/assessments/a1/completion") {
        rows = [asmt({ id: "a1" })];
        return ok({ ok: true });
      }
      return p === "/assessments" ? ok({ assessments: rows }) : undefined;
    });
    renderAt("/assessments");
    await userEvent.click(await screen.findByRole("button", { name: "I completed this" }));
    expect(await screen.findByText(/Completed 23 Dec 2026/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ confirmed: true });
    await userEvent.click(screen.getByRole("button", { name: "Mark as not completed" }));
    const dialog = screen.getByRole("alertdialog", { name: "Mark as not completed?" });
    expect(dialog).toHaveTextContent("Mark this assessment as not completed? Your progress and plan are updated. ARC keeps the completion history.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Mark as not completed" }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Mark as not completed" }));
    expect(await screen.findByRole("button", { name: "I completed this" })).toBeInTheDocument();
    expect(calls.find((c) => c.method === "DELETE")!.body).toEqual({ confirmed: true });
  });

  it("filters by skill, topic and status with URL state, with empty and filtered-empty states", async () => {
    server();
    renderAt("/assessments?skill=react");
    expect(await screen.findByText("Assessment a2")).toBeInTheDocument();
    expect(screen.queryByText("Assessment a1")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("Assessment a1")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Status"), "completed");
    expect(await screen.findByText("Assessment a4")).toBeInTheDocument();
    expect(screen.queryByText("Assessment a1")).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Skill"), "react");
    expect(await screen.findByText("No assessments match these filters")).toBeInTheDocument();
  });

  it("shows empty, error with Retry, and a conflict note", async () => {
    server([]);
    const a = renderAt("/assessments");
    expect(await screen.findByText("No assessments published yet")).toBeInTheDocument();
    a.unmount();
    vi.unstubAllGlobals();
    let fail = true;
    server(list, (m, p) => (p === "/assessments" && fail ? err(500, "server_error") : undefined));
    const b = renderAt("/assessments");
    expect(await screen.findByText("Could not load assessments")).toHaveTextContent("Could not load assessments");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Assessment a1")).toBeInTheDocument();
    b.unmount();
    vi.unstubAllGlobals();
    server([asmt({ id: "a1" })], (m) => (m === "PUT" ? err(409, "skill_not_active", "x") : undefined));
    renderAt("/assessments");
    await userEvent.click(await screen.findByRole("button", { name: "I completed this" }));
    expect(await screen.findByText("Updated on another device. Refreshed.")).toBeInTheDocument();
  });

  it("stacks the row buttons full width on mobile", async () => {
    setViewport(MOBILE);
    server([asmt({ id: "a1" })]);
    renderAt("/assessments");
    const done = await screen.findByRole("button", { name: "I completed this" });
    expect(done.className).toMatch(/w-full/);
    expect(screen.getByRole("link", { name: /Open assessment/ }).className).toMatch(/w-full/);
  });
});
