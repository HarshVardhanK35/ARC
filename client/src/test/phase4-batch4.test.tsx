import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Eligibility, InterviewMessage, InterviewSession } from "../lib/interviews";
import type { TrackList, TrackQuestion, TrackUnit } from "../lib/tracks";
import { DESKTOP, MOBILE, setViewport } from "./viewport";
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

const session = (over: Partial<InterviewSession> = {}): InterviewSession => ({
  id: "a".repeat(24), skillId: "js", skillTitle: "JavaScript", priority: "P0", startLevel: 2, maxLevel: 3, status: "active", awaiting: "begin", answers: 0, hintsUsed: 0, maxAnswers: 12, maxHintsPerQuestion: 3, feedback: null, startedAt: "2026-12-24T06:00:00Z", finishedAt: null, ...over,
});
const msg = (seq: number, over: Partial<InterviewMessage> = {}): InterviewMessage => ({ seq, role: "interviewer", kind: "question", content: "What is a closure?", difficulty: 2, status: "ok", createdAt: null, ...over });
const elig = (over: Partial<Eligibility> = {}): Eligibility => ({ skills: [{ id: "js", title: "JavaScript", priority: "P0", levels: [1, 2, 3] }, { id: "git", title: "Git", priority: "P1", levels: [1, 2] }, { id: "net", title: "Networking", priority: "P2", levels: [1] }], lockedCount: 4, activeSession: null, aiAvailable: true, ...over });

describe("Practice tabs", () => {
  it("shows the four sections as links and marks the current one", async () => {
    installServer((m, p) => (p.startsWith("/practice/exercises") || p === "/practice/summary" ? undefined : undefined));
    renderAt("/practice/interviews");
    const nav = await screen.findByRole("navigation", { name: "Practice sections" });
    expect(within(nav).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Exercises", "/practice"], ["Interviews", "/practice/interviews"], ["Experience", "/practice/tracks/experience"], ["Communication", "/practice/tracks/communication"],
    ]);
    expect(within(nav).getByRole("link", { name: "Interviews" })).toHaveAttribute("aria-current", "page");
  });
});

describe("Interviews page", () => {
  const serve = (e: Eligibility, history: InterviewSession[] = []) => installServer((m, p, body) => (p === "/interviews/eligibility" ? ok(e) : p === "/interviews" && m === "GET" ? ok({ sessions: history }) : p === "/interviews" && m === "POST" ? ok({ session: session({ id: "b".repeat(24), skillId: body.skillId, startLevel: body.level }) }) : p.startsWith("/interviews/") && m === "GET" ? ok({ session: session({ id: "b".repeat(24) }), messages: [], aiAvailable: true }) : undefined));

  it("offers completed skills with levels by priority and starts an interview", async () => {
    serve(elig());
    renderAt("/practice/interviews");
    expect(await screen.findByRole("heading", { name: "Start an interview" })).toBeInTheDocument();
    const lvl = screen.getByLabelText("Starting level") as HTMLSelectElement;
    expect([...lvl.options].map((o) => o.value)).toEqual(["1", "2", "3"]); // P0: L1 to L3
    await userEvent.selectOptions(screen.getByLabelText("Skill"), "git");
    expect([...(screen.getByLabelText("Starting level") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["1", "2"]); // P1: L1 to L2
    await userEvent.selectOptions(screen.getByLabelText("Skill"), "net");
    expect([...(screen.getByLabelText("Starting level") as HTMLSelectElement).options].map((o) => o.value)).toEqual(["1"]); // P2: L1
    expect(screen.getByText("4 more skills unlock as you complete them.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Skill"), "js");
    await userEvent.selectOptions(screen.getByLabelText("Starting level"), "3");
    await userEvent.click(screen.getByRole("button", { name: "Start interview" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.path === "/interviews")?.body).toEqual({ skillId: "js", level: 3 }));
    expect(await screen.findByRole("heading", { level: 1, name: "JavaScript interview" })).toBeInTheDocument();
  });

  it("explains that nothing is unlocked yet, and never blocks anything", async () => {
    serve(elig({ skills: [], lockedCount: 49 }));
    renderAt("/practice/interviews");
    expect(await screen.findByText("No interviews unlocked yet")).toBeInTheDocument();
    expect(screen.getByText(/never blocks progress/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start interview" })).not.toBeInTheDocument();
  });

  it("continues an interview in progress and lists the history", async () => {
    const active = session({ awaiting: "answer", answers: 2 });
    serve(elig({ activeSession: active }), [active, session({ id: "c".repeat(24), status: "finished", skillTitle: "Git", answers: 6, hintsUsed: 1 })]);
    renderAt("/practice/interviews");
    expect(await screen.findByRole("link", { name: "Continue interview" })).toHaveAttribute("href", `/practice/interviews/${active.id}`);
    expect(screen.getByRole("button", { name: "Start interview" })).toBeDisabled();
    const hist = screen.getByRole("region", { name: "Interview history" });
    expect(within(hist).getByRole("link", { name: "Review Git interview" })).toBeInTheDocument();
    expect(within(hist).getByText(/6 answers · 1 hints/)).toBeInTheDocument();
  });

  it("shows an error with Retry and an AI-unavailable note", async () => {
    let n = 0;
    installServer((m, p) => (p === "/interviews/eligibility" ? (++n === 1 ? err(500, "server_error", "Boom") : ok(elig({ aiAvailable: false }))) : p === "/interviews" ? ok({ sessions: [] }) : undefined));
    renderAt("/practice/interviews");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load interviews");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/AI interviewer is not available/)).toBeInTheDocument();
  });
});

describe("Interview session", () => {
  const id = "a".repeat(24);
  it("runs begin, answer, hint and finish; failures keep the text and Retry resends the same id", async () => {
    let step = 0;
    const sent: { path: string; body: any }[] = [];
    installServer((m, p, body) => {
      if (p === `/interviews/${id}` && m === "GET") return ok({ session: session(), messages: [], aiAvailable: true });
      if (p === `/interviews/${id}/messages`) {
        sent.push({ path: p, body });
        step++;
        if (body.action === "begin") return ok({ session: session({ awaiting: "answer" }), messages: [msg(1, { role: "learner", kind: "begin", content: "Start" }), msg(2)] });
        if (body.action === "answer" && step === 2) return err(503, "ai_unavailable", "The interviewer is not available right now. Your text is saved; try again later.", { messages: [msg(3, { role: "learner", kind: "answer", content: "It captures scope", status: "failed" })] });
        if (body.action === "answer") return ok({ session: session({ awaiting: "answer", answers: 1 }), messages: [msg(3, { role: "learner", kind: "answer", content: "It captures scope" }), msg(4, { kind: "followup", content: "Why does it stay alive?", difficulty: 3 })] });
        return ok({ session: session({ awaiting: "answer", answers: 1, hintsUsed: 1 }), messages: [msg(5, { role: "learner", kind: "hint_request", content: "Hint" }), msg(6, { kind: "hint", content: "Think about references.", difficulty: null })] });
      }
      if (p === `/interviews/${id}/finish`) return ok({ session: session({ status: "finished", awaiting: "answer", answers: 1, hintsUsed: 1, feedback: { summary: "Good fundamentals.", strengths: ["Clear"], gaps: ["Depth"], suggestions: ["Revise scope chains"], topicsToRevisit: ["Closures"] } }), messages: [] });
      return undefined;
    });
    renderAt(`/practice/interviews/${id}`);
    await userEvent.click(await screen.findByRole("button", { name: "Start interview" }));
    expect(await screen.findByText("What is a closure?")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Your answer/), "It captures scope");
    await userEvent.click(screen.getByRole("button", { name: "Send answer" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your text is saved");
    expect((alert.textContent ?? "").match(/saved/gi)).toHaveLength(1);
    expect(screen.getByText("It captures scope", { selector: "p" })).toBeInTheDocument(); // shown as not sent, never lost
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Why does it stay alive?")).toBeInTheDocument();
    const answers = sent.filter((s) => s.body.action === "answer");
    expect(answers).toHaveLength(2);
    expect(answers[1].body.clientMessageId).toBe(answers[0].body.clientMessageId); // resend, not a new message
    expect(screen.getByLabelText(/Your answer/)).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: /^Hint \(/ }));
    expect(await screen.findByText("Think about references.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Hint \(1 of 3 used for this question\)/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Finish interview and get feedback" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Finish and get feedback" }));
    const fb = await screen.findByRole("region", { name: "Interview feedback" });
    expect(within(fb).getByText("Good fundamentals.")).toBeInTheDocument();
    expect(within(fb).getByText("Revise scope chains")).toBeInTheDocument();
    expect(within(fb).getByText(/not a score or a pass mark/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Your answer/)).not.toBeInTheDocument();
  });

  it("shows a finished interview's transcript and feedback read-only, and a missing interview as unavailable", async () => {
    installServer((m, p) => (p === `/interviews/${id}` ? ok({ session: session({ status: "finished", answers: 1, feedback: null }), messages: [msg(1, { role: "learner", kind: "begin", content: "Start" }), msg(2), msg(3, { role: "learner", kind: "answer", content: "My answer" })], aiAvailable: true }) : undefined));
    const a = renderAt(`/practice/interviews/${id}`);
    expect(await screen.findByText("My answer")).toBeInTheDocument();
    expect(screen.getByText("No answers were given, so there is no feedback.")).toBeInTheDocument();
    a.unmount();
    vi.unstubAllGlobals();
    installServer(() => undefined);
    renderAt(`/practice/interviews/${id}`);
    expect(await screen.findByText("This interview is not available.")).toBeInTheDocument();
  });
});

describe("Experience and communication tracks", () => {
  const list = (over: Partial<TrackList> = {}): TrackList => ({
    kind: "experience", aiAvailable: true,
    tracks: [{ id: "exp", title: "Project learning", summary: "Factual project learning", fixture: false,
      units: [{ id: "u1", title: "Overview", ownership: "professional", completed: true }, { id: "u2", title: "Architecture", ownership: "collaborative", completed: false }],
      questions: [{ id: "q1", title: "Describe your part", ownership: "collaborative", unlocked: false, unitIds: ["u1", "u2"], attempts: 0, lastScore: null }, { id: "q2", title: "Second", ownership: "professional", unlocked: true, unitIds: ["u1"], attempts: 2, lastScore: 72 }] }],
    ...over,
  });
  const unit = (over: Partial<TrackUnit> = {}): TrackUnit => ({ id: "u2", title: "Architecture", ownership: "collaborative", fixture: false, track: { id: "exp", kind: "experience", title: "Project learning" }, markdown: "# Architecture\n\nFactual text here.", completed: false, completedAt: null, previous: { id: "u1", title: "Overview" }, next: null, ...over });
  const question = (over: Partial<TrackQuestion> = {}): TrackQuestion => ({ id: "q2", title: "Second", prompt: "What did you own?", ownership: "professional", fixture: false, track: { id: "exp", kind: "experience", title: "Project learning" }, units: [{ id: "u1", title: "Overview", completed: true }], unlocked: true, maxAnswerChars: 4000, aiAvailable: true, submissions: [], ...over });

  it("lists learning and questions with studied, locked and score states, and distinguishes ownership on the experience track only", async () => {
    installServer((m, p) => (p === "/tracks/kinds/experience" ? ok(list()) : p === "/tracks/kinds/communication" ? ok(list({ kind: "communication" })) : undefined));
    const a = renderAt("/practice/tracks/experience");
    expect(await screen.findByText("Project learning")).toBeInTheDocument();
    expect(screen.getByText("Studied · Professional work")).toBeInTheDocument();
    expect(screen.getByText("Not studied · Collaborative work")).toBeInTheDocument();
    expect(screen.getByText("Study the linked learning first")).toBeInTheDocument();
    expect(screen.getByText(/2 answers, last score 72/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Study Architecture" })).toHaveAttribute("href", "/practice/tracks/experience/learn/u2");
    expect(screen.getByRole("link", { name: "Open question Second" })).toHaveAttribute("href", "/practice/tracks/experience/q/q2");
    a.unmount();
    renderAt("/practice/tracks/communication");
    expect(await screen.findByText("Not studied")).toBeInTheDocument(); // no ownership wording outside the experience track
    expect(screen.queryByText(/Collaborative work/)).not.toBeInTheDocument();
  });

  it("shows empty and error states", async () => {
    installServer((m, p) => (p === "/tracks/kinds/experience" ? ok(list({ tracks: [] })) : undefined));
    const a = renderAt("/practice/tracks/experience");
    expect(await screen.findByText("Nothing published yet")).toBeInTheDocument();
    a.unmount();
    vi.unstubAllGlobals();
    installServer(() => err(500, "server_error", "Boom"));
    renderAt("/practice/tracks/experience");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this section");
  });

  it("marks a unit as studied only after the confirmation checkbox, and undoes it with a dialog", async () => {
    let u = unit();
    installServer((m, p) => (p === "/tracks/units/u2" ? ok({ unit: u }) : p === "/tracks/units/u2/completion" ? (u = unit({ completed: m === "PUT", completedAt: m === "PUT" ? "2026-12-24T06:00:00Z" : null }), ok({ unit: u })) : undefined));
    renderAt("/practice/tracks/experience/learn/u2");
    expect(await screen.findByText("Factual text here.")).toBeInTheDocument();
    const btn = screen.getByRole("button", { name: "Mark as studied" });
    expect(btn).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(btn);
    expect(await screen.findByText(/^Studied 24 Dec 2026/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ confirmed: true });
    await userEvent.click(screen.getByRole("button", { name: "Mark as not studied" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Mark as not studied" }));
    expect(await screen.findByRole("button", { name: "Mark as studied" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Previous: Overview/ })).toHaveAttribute("href", "/practice/tracks/experience/learn/u1");
  });

  it("keeps a locked question locked and links to the unstudied learning", async () => {
    installServer((m, p) => (p === "/tracks/questions/q1" ? ok({ question: question({ id: "q1", unlocked: false, units: [{ id: "u1", title: "Overview", completed: true }, { id: "u2", title: "Architecture", completed: false }] }) }) : undefined));
    renderAt("/practice/tracks/experience/q/q1");
    expect(await screen.findByRole("heading", { name: "Study the learning first" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Architecture" })).toHaveAttribute("href", "/practice/tracks/experience/learn/u2");
    expect(screen.queryByLabelText(/Your answer/)).not.toBeInTheDocument();
  });

  it("submits an answer, shows the score, dimensions, mistakes, improvements and the revealed reference answer", async () => {
    let subs: TrackQuestion["submissions"] = [];
    installServer((m, p, body) => {
      if (p === "/tracks/questions/q2") return ok({ question: question({ submissions: subs }) });
      if (p === "/tracks/questions/q2/submissions") {
        subs = [{ id: "s1", attempt: 1, answer: body.answer, status: "evaluated", createdAt: "2026-12-24T06:00:00Z", evaluatedAt: "2026-12-24T06:00:05Z", evaluation: { score: 31, dimensions: { accuracy: 3, completeness: 4, relevance: 5, language: 6, structure: 5, professional: 6, ownership: null }, summary: "Needs more detail.", mistakes: ["Missed caching."], improvements: ["Add the trade-off."] }, referenceAnswer: "The reference says X." }];
        return ok({ submission: subs[0] });
      }
      return undefined;
    });
    renderAt("/practice/tracks/experience/q/q2");
    expect(screen.queryByText("Reference answer")).not.toBeInTheDocument();
    await userEvent.type(await screen.findByLabelText(/Your answer/), "I built the cache layer.");
    await userEvent.click(screen.getByRole("button", { name: "Submit for evaluation" }));
    const res = await screen.findByText(/Score 31/);
    expect(res).toBeInTheDocument();
    expect(screen.getByText(/not a pass mark/)).toBeInTheDocument(); // low score is still shown with the reference
    expect(screen.getByText("Needs more detail.")).toBeInTheDocument();
    expect(screen.getByText("Missed caching.")).toBeInTheDocument();
    expect(screen.getByText("Add the trade-off.")).toBeInTheDocument();
    expect(screen.getByText("Technical accuracy")).toBeInTheDocument();
    expect(screen.getByText("Not applicable")).toBeInTheDocument();
    expect(await screen.findByText("The reference says X.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Your answer/)).toHaveValue("");
  });

  it("preserves the answer after a failed evaluation and Retry resends the same submission id", async () => {
    const ids: string[] = [];
    let n = 0;
    installServer((m, p, body) => {
      if (p === "/tracks/questions/q2") return ok({ question: question({ aiAvailable: false }) });
      if (p === "/tracks/questions/q2/submissions") {
        ids.push(body.clientSubmissionId);
        return ++n === 1 ? err(503, "ai_unavailable", "The evaluator is not available right now. Your text is saved; try again later.") : ok({ submission: { id: "s1", attempt: 1, answer: body.answer, status: "evaluated", createdAt: null, evaluatedAt: null, evaluation: { score: 80, dimensions: { accuracy: 8 }, summary: "Good.", mistakes: [], improvements: [] }, referenceAnswer: "Ref." } });
      }
      return undefined;
    });
    renderAt("/practice/tracks/communication/q/q2");
    expect(await screen.findByText(/AI evaluator is not available right now/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Your answer/), "My typed answer");
    await userEvent.click(screen.getByRole("button", { name: "Submit for evaluation" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your text is saved; try again later.");
    expect((alert.textContent ?? "").match(/saved/gi)).toHaveLength(1);
    expect(screen.getByLabelText(/Your answer/)).toHaveValue("My typed answer");
    await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(ids).toHaveLength(2));
    expect(ids[1]).toBe(ids[0]);
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("says the answer is saved only once when the server message already says so", async () => {
    installServer((m, p) => (p === "/tracks/questions/q2" ? ok({ question: question() }) : p === "/tracks/questions/q2/submissions" ? err(502, "ai_invalid_response", "The evaluation could not be read. Your answer is saved; try again.") : undefined));
    renderAt("/practice/tracks/experience/q/q2");
    await userEvent.type(await screen.findByLabelText(/Your answer/), "Typed");
    await userEvent.click(screen.getByRole("button", { name: "Submit for evaluation" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The evaluation could not be read. Your answer is saved; try again.");
    expect((alert.textContent ?? "").match(/saved/gi)).toHaveLength(1);
    expect(screen.getByLabelText(/Your answer/)).toHaveValue("Typed");
  });

  it("is usable on mobile (full-width primary actions)", async () => {
    setViewport(MOBILE);
    installServer((m, p) => (p === "/tracks/questions/q2" ? ok({ question: question() }) : undefined));
    renderAt("/practice/tracks/experience/q/q2");
    expect((await screen.findByRole("button", { name: "Submit for evaluation" })).className).toContain("max-[767px]:w-full");
  });
});
