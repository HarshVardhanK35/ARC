import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, ExerciseDetail } from "../lib/practice";
import { DESKTOP, MOBILE, TABLET, setViewport } from "./viewport";
import { calls, detail, err, installServer, ok, renderAt, state, msg } from "./practiceHelpers";

beforeAll(async () => {
  configure({ asyncUtilTimeout: 4000 });
  vi.setConfig({ testTimeout: 20000 });
  await import("../components/lesson/MarkdownView");
}, 60_000);
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setViewport(DESKTOP);
});
afterEach(() => vi.unstubAllGlobals());

const HINTS = ["Remember it in an outer variable.", "Keep a flag and a stored result.", "function once(fn) { /* skeleton */ }"];
const SOLUTION = "SOLUTION-MARKER reference";

interface World {
  ex: ExerciseDetail;
  messages: ChatMessage[];
  sendReply?: () => { status: number; body: unknown; headers?: Record<string, string> };
  conflictOn?: string;
}

function world(w: World) {
  const hasDone = () => (w.ex.state.completionCount ?? 0) >= 1;
  const sync = () => {
    w.ex.hints = HINTS.slice(0, w.ex.state.hintsUnlocked).map((text, i) => ({ level: i + 1, text }));
    w.ex.solution = hasDone() ? { markdown: SOLUTION } : null;
    w.ex.solutionUnlocked = hasDone();
  };
  installServer((method, path, body) => {
    const id = w.ex.id;
    const base = `/practice/exercises/${id}`;
    if (w.conflictOn && path.startsWith(`${base}/${w.conflictOn}`)) {
      w.ex.state = state({ ...w.ex.state, status: "completed", completionCount: 1, completedBefore: true, lastCompletedAt: "2026-12-18T09:00:00.000Z" });
      sync();
      return err(409, "already_completed", "refreshed", { exercise: w.ex });
    }
    if (method === "GET" && path === base) return ok({ exercise: w.ex });
    if (method === "PUT" && path === `${base}/start`) {
      w.ex.state = state({ ...w.ex.state, status: "in_progress" });
      return ok({ exercise: w.ex });
    }
    if (method === "POST" && path === `${base}/hints/next`) {
      if (body.level !== w.ex.state.hintsUnlocked + 1) return err(409, "hint_out_of_order", "x", { exercise: w.ex });
      w.ex.state = state({ ...w.ex.state, status: "in_progress", hintsUnlocked: body.level });
      sync();
      return ok({ exercise: w.ex });
    }
    if (method === "POST" && path === `${base}/complete`) {
      if (body?.confirmed !== true) return err(400, "confirmation_required");
      w.ex.state = state({ ...w.ex.state, status: "completed", completionCount: (w.ex.state.completionCount ?? 0) + 1, completedBefore: true, lastCompletedAt: "2026-12-23T10:00:00.000Z" });
      sync();
      return ok({ exercise: w.ex });
    }
    if (method === "POST" && path === `${base}/retry`) {
      w.ex.state = state({ ...w.ex.state, status: "in_progress", retryCount: w.ex.state.retryCount + 1 });
      sync();
      return ok({ exercise: w.ex });
    }
    if (method === "GET" && path === `${base}/messages`) return ok({ messages: w.messages, ai: { available: w.ex.ai.available } });
    if (method === "POST" && path === `${base}/messages`) {
      if (w.sendReply) {
        const r = w.sendReply();
        if (r.status === 200) return r;
        if (r.status === 504) w.messages = [...w.messages, msg({ seq: w.messages.length + 1, content: body.content, clientMessageId: body.clientMessageId, status: "failed" })];
        return r;
      }
      const seq = w.messages.length + 1;
      w.messages = [...w.messages, msg({ seq, content: body.content, clientMessageId: body.clientMessageId }), msg({ seq: seq + 1, role: "assistant", content: "Where is the flag declared?", inReplyTo: seq })];
      return ok({ messages: w.messages.slice(-2) });
    }
    if (method === "DELETE" && path === `${base}/messages`) {
      w.messages = [];
      return ok({ deleted: 1 });
    }
    return undefined;
  });
}

const open = async (w: World) => {
  world(w);
  renderAt(`/practice/${w.ex.id}`);
  return screen.findByRole("heading", { level: 1, name: w.ex.title });
};
const fresh = (over: Partial<ExerciseDetail> = {}): World => ({ ex: detail(over), messages: [] });

describe("Exercise workspace (4A): content and fixtures", () => {
  it("renders requirements, deliverables, public tests, starter code and the fixture label; no solution or locked hints", async () => {
    await open(fresh({ fixture: true }));
    expect(await screen.findByText(/calls fn one time/)).toBeInTheDocument();
    expect(screen.getByText("An exported once function.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Public tests" })).toHaveTextContent("returns first result");
    await waitFor(() => expect(document.querySelector("pre code")?.textContent).toContain("function once(fn) {}"));
    expect(screen.getAllByText("Fixture").length).toBeGreaterThan(0);
    expect(screen.getByText(/not counted in your practical completion/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("SOLUTION-MARKER");
    for (const h of HINTS) expect(document.body.textContent).not.toContain(h);
    expect(screen.getByText("0 of 3 used")).toBeInTheDocument();
    expect(screen.getByText(/Unlocks after you mark this exercise completed/)).toBeInTheDocument();
  });

  it("prediction exercises show no test table or starter code", async () => {
    await open(fresh({ type: "prediction", publicTestCases: [], starterCode: null }));
    expect(screen.queryByRole("region", { name: "Public tests" })).not.toBeInTheDocument();
    expect(screen.queryByText("Starter code")).not.toBeInTheDocument();
  });

  it("shows not-available for a missing exercise and a retryable error otherwise", async () => {
    installServer(() => err(404, "not_found"));
    renderAt("/practice/nope");
    expect(await screen.findByText("This exercise is not available.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Practice" })).toHaveAttribute("href", "/practice");
  });
  it("shows the approved failure wording with Retry", async () => {
    installServer(() => err(500, "server_error"));
    renderAt("/practice/x");
    expect(await screen.findByText("Check your connection and try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });
});

describe("Exercise workspace: hints, completion, retry, solution", () => {
  it("unlocks hints one at a time and only the next level is offered", async () => {
    await open(fresh());
    expect(screen.queryByRole("button", { name: "Show hint 2" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show hint 1" }));
    expect(await screen.findByText(HINTS[0])).toBeInTheDocument();
    expect(screen.getByText("1 of 3 used")).toBeInTheDocument();
    expect(screen.queryByText(HINTS[1])).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show hint 2" }));
    expect(await screen.findByText(HINTS[1])).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show hint 2" })).not.toBeInTheDocument();
    expect(calls.filter((c) => c.path.endsWith("/hints/next")).map((c) => c.body.level)).toEqual([1, 2]);
  });

  it("needs the confirmation to complete, unlocks the solution, and keeps it after a retry", async () => {
    await open(fresh());
    const mark = screen.getByRole("button", { name: "Mark as completed" });
    expect(mark).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: /I implemented and tested this myself/ }));
    await userEvent.click(mark);
    expect(await screen.findByText(/self-attested/)).toBeInTheDocument();
    expect(await screen.findByText("SOLUTION-MARKER reference")).toBeInTheDocument();
    expect(calls.find((c) => c.path.endsWith("/complete"))!.body).toEqual({ confirmed: true });
    await userEvent.click(screen.getByRole("button", { name: "Practise again" }));
    expect(await screen.findByRole("button", { name: "Mark as completed" })).toBeDisabled();
    expect(screen.getByText(/Completed before · Retries 1/)).toBeInTheDocument();
    expect(screen.getByText("SOLUTION-MARKER reference")).toBeInTheDocument();
    expect(screen.getByText(/Stays available, including after a retry/)).toBeInTheDocument();
  });

  it("refreshes and says so when another device already changed the exercise", async () => {
    const w = fresh();
    w.conflictOn = "hints";
    await open(w);
    await userEvent.click(screen.getByRole("button", { name: "Show hint 1" }));
    expect(await screen.findByText("Updated on another device. The exercise has been refreshed.")).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Completion" })).toHaveTextContent("self-attested");
  });

  it("reports a failed action without losing the page", async () => {
    const w = fresh();
    await open(w);
    const orig = w.ex.state;
    void orig;
    installServer((m, p) => (m === "GET" && p === `/practice/exercises/${w.ex.id}` ? ok({ exercise: w.ex }) : m === "GET" ? ok({ messages: [], ai: { available: true } }) : err(500, "server_error", "Boom")));
    await userEvent.click(screen.getByRole("button", { name: "Show hint 1" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not show the hint. Boom");
    expect(screen.getByRole("button", { name: "Show hint 1" })).toBeEnabled();
  });

  it("starts an exercise explicitly", async () => {
    await open(fresh());
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("In progress")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
  });
});

describe("Exercise workspace: coach", () => {
  const composer = () => screen.getByLabelText("Message the coach") as HTMLTextAreaElement;

  it("sends a message, shows the reply and the 4,000 counter, and clears the draft", async () => {
    await open(fresh());
    expect(screen.getByText("0 / 4,000")).toBeInTheDocument();
    await userEvent.type(composer(), "Why does my flag reset?");
    expect(screen.getByText("23 / 4,000")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Send/ }));
    expect(await screen.findByText("Where is the flag declared?")).toBeInTheDocument();
    expect(screen.getByText("Why does my flag reset?")).toBeInTheDocument();
    expect(composer().value).toBe("");
    const post = calls.find((c) => c.method === "POST" && c.path.endsWith("/messages"))!;
    expect(post.body.content).toBe("Why does my flag reset?");
    expect(typeof post.body.clientMessageId).toBe("string");
  });

  it("blocks over-long messages and shows the empty state first", async () => {
    await open(fresh());
    expect(await screen.findByText(/No messages yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Send/ })).toBeDisabled();
    const long = "x".repeat(4001);
    await userEvent.click(composer());
    await userEvent.paste(long);
    expect(screen.getByText("4,001 / 4,000")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Send/ })).toBeDisabled();
  });

  it("marks a failed message, then resends it with the SAME id without duplicating", async () => {
    const w = fresh();
    let fail = true;
    w.sendReply = () => {
      if (fail) return err(504, "ai_timeout", "slow", { messages: [] });
      w.messages = [msg({ seq: 1, content: "Is a flag enough?", clientMessageId: w.messages[0].clientMessageId }), msg({ seq: 2, role: "assistant", content: "Think about scope.", inReplyTo: 1 })];
      return ok({ messages: w.messages });
    };
    await open(w);
    await userEvent.type(composer(), "Is a flag enough?");
    await userEvent.click(screen.getByRole("button", { name: /Send/ }));
    expect(await screen.findByText("Not sent.")).toBeInTheDocument();
    expect(screen.getByText("The coach took too long to answer.")).toBeInTheDocument();
    const firstId = calls.find((c) => c.method === "POST" && c.path.endsWith("/messages"))!.body.clientMessageId;
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: /Retry/ }));
    expect(await screen.findByText("Think about scope.")).toBeInTheDocument();
    const posts = calls.filter((c) => c.method === "POST" && c.path.endsWith("/messages"));
    expect(posts).toHaveLength(2);
    expect(posts[1].body.clientMessageId).toBe(firstId);
    expect(screen.getAllByText("Is a flag enough?")).toHaveLength(1);
  });

  it("shows each service state and restores the draft when the message was never stored", async () => {
    const cases: [number, string, string, Record<string, unknown>, Record<string, string> | undefined, string][] = [
      [503, "ai_unavailable", "The coach is unavailable.", {}, undefined, "Everything else on this page still works."],
      [429, "ai_rate_limited", "Too many messages.", {}, { "Retry-After": "42" }, "Try again in 42 seconds."],
      [429, "ai_limit_reached", "Daily message limit reached.", {}, undefined, "Try again tomorrow."],
      [409, "busy", "The coach is still answering your last message.", {}, undefined, ""],
      [400, "conversation_full", "This conversation is full.", {}, undefined, "Clear it to continue."],
    ];
    for (const [status, code, title, extra, headers, body] of cases) {
      const w = fresh();
      w.sendReply = () => err(status, code, "x", extra, headers);
      document.body.innerHTML = "";
      sessionStorage.clear();
      await open(w);
      await userEvent.type(composer(), "keep me");
      await userEvent.click(screen.getByRole("button", { name: /Send/ }));
      const note = await screen.findByText(title);
      if (body) expect(note.closest("div")).toHaveTextContent(body);
      await waitFor(() => expect(composer().value).toBe("keep me"));
      vi.unstubAllGlobals();
    }
  });

  it("shows a filtered reply only as the approved notice, never its stored text", async () => {
    const w = fresh();
    w.messages = [msg({ seq: 1, content: "my question" }), msg({ seq: 2, role: "assistant", status: "filtered", content: "STORED-SAFE-TEXT replacement", inReplyTo: 1 })];
    await open(w);
    expect(await screen.findByText("This reply was filtered and is not shown.")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("STORED-SAFE-TEXT");
    expect(screen.getByText("my question")).toBeInTheDocument();
  });

  it("works without Groq: shows the unavailable state, disables Send, hints and completion still work", async () => {
    await open(fresh({ ai: { available: false } }));
    expect(await screen.findByText("The coach is unavailable.")).toBeInTheDocument();
    await userEvent.type(composer(), "hi");
    expect(screen.getByRole("button", { name: /Send/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Show hint 1" }));
    expect(await screen.findByText(HINTS[0])).toBeInTheDocument();
  });

  it("clears only after confirmation, with focus in the dialog, Esc to cancel, and a busy conflict message", async () => {
    const w = fresh();
    w.messages = [msg({ seq: 1, content: "q" }), msg({ seq: 2, role: "assistant", content: "a", inReplyTo: 1 })];
    await open(w);
    const clear = await screen.findByRole("button", { name: "Clear conversation" });
    await waitFor(() => expect(clear).toBeEnabled());
    await userEvent.click(clear);
    const dialog = screen.getByRole("alertdialog", { name: "Clear this conversation?" });
    expect(dialog).toHaveTextContent("Completion, hints and retries are kept.");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await userEvent.click(clear);
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Clear conversation" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    expect(await screen.findByText(/No messages yet/)).toBeInTheDocument();

    const busy = fresh();
    busy.messages = [msg({ seq: 1 })];
    document.body.innerHTML = "";
    const real = vi.mocked(fetch);
    void real;
    await open(busy);
    const orig = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => (init?.method === "DELETE" ? new Response(JSON.stringify({ error: { code: "busy", message: "b", requestId: "r" } }), { status: 409 }) : orig(u, init))));
    await userEvent.click(await screen.findByRole("button", { name: "Clear conversation" }));
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Clear conversation" }));
    expect(await screen.findByText(/still answering your last message/)).toBeInTheDocument();
  });
});

describe("Exercise workspace: responsive layouts keep the draft", () => {
  it("tablet: segmented control switches sections and the unsent draft survives", async () => {
    setViewport(TABLET);
    await open(fresh());
    const tabs = screen.getByRole("tablist", { name: "Workspace sections" });
    await userEvent.click(within(tabs).getByRole("tab", { name: "Coach" }));
    await userEvent.type(screen.getByLabelText("Message the coach"), "unsent thought");
    await userEvent.click(within(tabs).getByRole("tab", { name: "Solution" }));
    expect(within(tabs).getByRole("tab", { name: "Solution" })).toHaveAttribute("aria-selected", "true");
    await userEvent.click(within(tabs).getByRole("tab", { name: "Coach" }));
    expect((screen.getByLabelText("Message the coach") as HTMLTextAreaElement).value).toBe("unsent thought");
  });

  it("mobile: Requirements open by default, sections are button disclosures and the draft survives closing Coach", async () => {
    setViewport(MOBILE);
    await open(fresh());
    expect(screen.getByRole("button", { name: "Requirements" })).toHaveAttribute("aria-expanded", "true");
    const coach = screen.getByRole("button", { name: "Coach" });
    expect(coach).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(coach);
    await userEvent.type(screen.getByLabelText("Message the coach"), "draft text");
    await userEvent.click(coach);
    await userEvent.click(coach);
    expect((screen.getByLabelText("Message the coach") as HTMLTextAreaElement).value).toBe("draft text");
  });

  it("a draft is remembered when the page is reopened", async () => {
    sessionStorage.setItem("arc.draft.ex-1", "from before");
    await open(fresh());
    expect((screen.getByLabelText("Message the coach") as HTMLTextAreaElement).value).toBe("from before");
  });
});

describe("completion bar placement (UI-01, UI-02)", () => {
  const bar = () => screen.getByRole("region", { name: "Completion" });
  it.each([["desktop", DESKTOP, "-40px"], ["tablet", TABLET, "-32px"], ["mobile", MOBILE, "-24px"]] as const)("is flush with the bottom of the scroll area on %s and has horizontal padding", async (_n, w, bottom) => {
    setViewport(w);
    await open(fresh());
    expect(bar().style.bottom).toBe(bottom); // cancels the padding of <main>, so there is no gap above the viewport edge
    expect(bar().className).toMatch(/sticky/);
    expect(bar().className).toMatch(/px-4/);
    expect(bar().className).toMatch(/desktop:px-6/);
  });
  it("stays in the normal flow after the content, so it never permanently covers it", async () => {
    await open(fresh());
    const main = bar().parentElement!;
    expect(main.lastElementChild).toBe(bar());
  });
  it("keeps the checkbox label and the button usable when narrow", async () => {
    setViewport(MOBILE);
    await open(fresh());
    expect(within(bar()).getByRole("checkbox")).toBeInTheDocument();
    const button = within(bar()).getByRole("button", { name: "Mark as completed" });
    expect(button.className).toMatch(/w-full/);
    expect(button.className).toMatch(/min-h-11/);
  });
});

describe("coach composer height (UI-03)", () => {
  const area = () => screen.getByLabelText("Message the coach") as HTMLTextAreaElement;
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
  beforeEach(() => {
    Object.defineProperty(HTMLTextAreaElement.prototype, "scrollHeight", { configurable: true, get() { return Math.max(1, (this as HTMLTextAreaElement).value.split("\n").length) * 24; } });
  });
  afterEach(() => {
    delete (HTMLTextAreaElement.prototype as any).scrollHeight;
    if (original) Object.defineProperty(HTMLElement.prototype, "scrollHeight", original);
  });

  it("grows for short messages, caps at 160px with internal scrolling, and resets after sending", async () => {
    await open(fresh());
    await userEvent.click(area());
    await userEvent.paste("one\ntwo\nthree");
    expect(area().style.height).toBe("72px");
    expect(area().style.overflowY).toBe("hidden");
    await userEvent.paste("\n" + Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n"));
    expect(area().style.height).toBe("160px");
    expect(area().style.overflowY).toBe("auto");
    expect(area().className).toMatch(/max-h-40/);
    expect(screen.getByRole("button", { name: /Send/ })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: /Send/ }));
    await waitFor(() => expect(area().value).toBe(""));
    expect(area().style.height).toBe("24px");
    expect(area().style.overflowY).toBe("hidden");
  });

  it("a very long pasted message keeps the 4,000-character limit and the draft", async () => {
    await open(fresh());
    await userEvent.click(area());
    await userEvent.paste("x".repeat(4100));
    expect(screen.getByText("4,100 / 4,000")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Send/ })).toBeDisabled();
    expect(area().style.height).toBe("24px"); // one very long line: capped by max-h and scrolls, never taller than 160px
    expect(sessionStorage.getItem("arc.draft.ex-1")).toHaveLength(4100);
  });
});

describe("mobile completion bar (UI-04)", () => {
  const bar = () => screen.getByRole("region", { name: "Completion" });
  it("uses the short wording, a full-width button and compact spacing", async () => {
    setViewport(MOBILE);
    await open(fresh());
    expect(within(bar()).getByText("I implemented and tested this myself.")).toBeInTheDocument();
    expect(within(bar()).getByText("Self-attested. ARC does not verify your code.")).toBeInTheDocument();
    expect(within(bar()).queryByText(/in my own editor/)).not.toBeInTheDocument();
    expect(within(bar()).getByRole("button", { name: "Mark as completed" }).className).toMatch(/w-full/);
    expect(bar().className).toMatch(/py-2/);
    expect(bar().style.bottom).toBe("-24px");
  });
  it("moves history, retries and the last completion date into the header; the bar keeps completion working", async () => {
    setViewport(MOBILE);
    const w = fresh({ state: state({ status: "in_progress", completedBefore: true, completionCount: 1, retryCount: 2, lastCompletedAt: "2026-12-18T09:00:00.000Z" }) });
    w.ex.solution = { markdown: "# Solution\n\nbody" };
    w.ex.solutionUnlocked = true;
    await open(w);
    const history = screen.getByLabelText("Completion history");
    expect(history).toHaveTextContent(/Completed before · Retries 2 · Last completed 1[78] Dec 2026/);
    expect(bar()).not.toHaveTextContent(/Retries/);
    await userEvent.click(within(bar()).getByRole("checkbox"));
    await userEvent.click(within(bar()).getByRole("button", { name: "Mark as completed" }));
    expect(await within(bar()).findByRole("button", { name: "Practise again" })).toBeInTheDocument();
    expect(bar()).toHaveTextContent("Completed");
  });
  it("keeps the long wording and history in the bar on desktop and tablet", async () => {
    for (const w of [DESKTOP, TABLET]) {
      setViewport(w);
      document.body.innerHTML = "";
      await open(fresh({ state: state({ status: "in_progress", completedBefore: true, completionCount: 1, retryCount: 1, lastCompletedAt: "2026-12-18T09:00:00.000Z" }) }));
      expect(within(bar()).getByText(/I implemented and tested this myself in my own editor/)).toBeInTheDocument();
      expect(bar()).toHaveTextContent(/Completed before · Retries 1/);
      expect(screen.queryByLabelText("Completion history")).not.toBeInTheDocument();
    }
  });
});

describe("tablet workspace tabs (UI-05)", () => {
  it("is pinned flush to the top of the scroll area (cancelling main padding) in normal and focus mode", async () => {
    setViewport(TABLET);
    await open(fresh());
    const tabs = screen.getByRole("tablist", { name: "Workspace sections" });
    expect(tabs.style.top).toBe("-32px");
    expect(tabs.className).toMatch(/sticky/);
    expect(tabs.className).toMatch(/bg-arc-bar/);
    await userEvent.click((await screen.findAllByRole("button", { name: /focus mode/i }))[0]);
    expect(screen.getByRole("tablist", { name: "Workspace sections" }).style.top).toBe("-32px");
    await userEvent.click(screen.getByRole("tab", { name: "Coach" }));
    await userEvent.type(screen.getByLabelText("Message the coach"), "draft stays");
    await userEvent.click(screen.getByRole("tab", { name: "Statement" }));
    await userEvent.click(screen.getByRole("tab", { name: "Coach" }));
    expect((screen.getByLabelText("Message the coach") as HTMLTextAreaElement).value).toBe("draft stays");
  });
});

describe("coach thread scrollbar (UI-08)", () => {
  it("reserves a gutter and right padding so the scrollbar cannot overlap messages", async () => {
    await open(fresh());
    const log = screen.getByRole("log", { name: "Conversation with the coach" });
    expect(log.className).toMatch(/overflow-y-auto/);
    expect(log.className).toMatch(/pr-3/);
    expect(log.className).toMatch(/scrollbar-gutter:stable/);
  });
});

describe("inline Retry presentation (UI-08 retry visibility)", () => {
  it("shows a failed message's Retry as a separate outlined button with an icon and a comfortable target", async () => {
    const w = fresh();
    w.messages = [msg({ seq: 1, content: "stuck", status: "failed", clientMessageId: "msg-fail-0001" })];
    await open(w);
    const note = await screen.findByText("Not sent.");
    expect(note.tagName).toBe("SPAN");
    const retry = screen.getByRole("button", { name: "Retry" });
    expect(retry.contains(note)).toBe(false);
    expect(retry.className).toMatch(/border /);
    expect(retry.className).toMatch(/min-h-11/);
    expect(retry.className).toMatch(/desktop:min-h-8/);
    expect(retry.className).not.toMatch(/underline/);
    expect(retry.querySelector("svg")).not.toBeNull();
    expect(retry).toHaveAttribute("type", "button");
  });

  it("keeps the retry behaviour (resend with the same message id; the server does the de-duplication) at every width", async () => {
    for (const w of [DESKTOP, TABLET, MOBILE]) {
      setViewport(w);
      document.body.innerHTML = "";
      const world = fresh();
      world.messages = [msg({ seq: 1, content: "stuck", status: "failed", clientMessageId: "msg-fail-0001" })];
      await open(world);
      if (w === MOBILE) await userEvent.click(screen.getByRole("button", { name: "Coach" }));
      if (w === TABLET) await userEvent.click(screen.getByRole("tab", { name: "Coach" }));
      await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
      await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/messages"))).toBe(true));
      expect(calls.filter((c) => c.method === "POST" && c.path.endsWith("/messages")).pop()!.body.clientMessageId).toBe("msg-fail-0001");
    }
  });

  it("uses the same button for a failed conversation load", async () => {
    const w = fresh();
    let fail = true;
    installServer((m, p) => {
      if (m === "GET" && p === `/practice/exercises/${w.ex.id}`) return ok({ exercise: w.ex });
      if (m === "GET" && p.endsWith("/messages")) return fail ? err(500, "server_error") : ok({ messages: [], ai: { available: true } });
      return undefined;
    });
    renderAt(`/practice/${w.ex.id}`);
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(retry.className).toMatch(/border /);
    expect(retry.querySelector("svg")).not.toBeNull();
    fail = false;
    await userEvent.click(retry);
    expect(await screen.findByText(/No messages yet/)).toBeInTheDocument();
  });
});
