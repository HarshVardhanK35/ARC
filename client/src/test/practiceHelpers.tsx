import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { AppRoutes } from "../app/App";
import { AuthProvider } from "../context/AuthContext";
import { FocusProvider } from "../context/FocusContext";
import type { ChatMessage, ExerciseDetail, ExerciseListItem, Summary } from "../lib/practice";

export type Reply = { status: number; body: unknown; headers?: Record<string, string> };
export type Handler = (method: string, path: string, body: any) => Reply | undefined;
export const calls: { method: string; path: string; body: any }[] = [];

export const ok = (body: unknown): Reply => ({ status: 200, body });
export const err = (status: number, code: string, message = "Failed", extra: Record<string, unknown> = {}, headers?: Record<string, string>): Reply => ({
  status,
  body: { error: { code, message, requestId: "r" }, ...extra },
  headers,
});

export function installServer(handler: Handler) {
  calls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const path = url.replace("/api/v1", "");
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ method, path, body });
      if (path === "/auth/me") return json(ok({ user: { id: "1", email: "me@example.test" } }));
      const r = handler(method, path, body) ?? err(404, "not_found", "Not found");
      return json(r);
    })
  );
}
const json = (r: Reply) => new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json", ...(r.headers ?? {}) } });

export const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <FocusProvider>
          <AppRoutes />
        </FocusProvider>
      </AuthProvider>
    </MemoryRouter>
  );

export const state = (over: Partial<ExerciseDetail["state"]> = {}): ExerciseDetail["state"] => ({
  status: "not_started",
  hintsUnlocked: 0,
  retryCount: 0,
  completedBefore: false,
  completionCount: 0,
  lastCompletedAt: null,
  lastActivityAt: null,
  startedAt: null,
  ...over,
});

export const listItem = (over: Partial<ExerciseListItem> = {}): ExerciseListItem => ({
  id: "ex-1",
  title: "Build a once() wrapper",
  type: "coding",
  difficulty: "medium",
  estimatedMinutes: 25,
  mandatory: true,
  fixture: false,
  skill: { id: "js", title: "JavaScript" },
  topics: [{ id: "js.t1", title: "Closures", order: 1, lessonAvailable: true }],
  state: state(),
  ...over,
});

export const detail = (over: Partial<ExerciseDetail> = {}): ExerciseDetail => ({
  ...listItem(),
  prompt: "Write `once(fn)` that calls fn one time.",
  starterCode: "function once(fn) {}",
  publicTestCases: [{ name: "returns first result", input: "add(1,2)", expected: "3" }],
  deliverables: ["An exported once function."],
  hints: [],
  hintsTotal: 3,
  solution: null,
  solutionUnlocked: false,
  ai: { available: true },
  contentVersion: "v",
  ...over,
} as ExerciseDetail);

export const summary = (over: Partial<Summary> = {}): Summary => ({
  overall: { total: 4, completed: 1, percent: 25 },
  mandatory: { total: 2, completed: 1, percent: 50 },
  byType: [{ id: "coding", total: 4, completed: 1, percent: 25 }],
  bySkill: [{ id: "js", title: "JavaScript", total: 4, completed: 1, percent: 25 }],
  byTopic: [
    { id: "js.t1", title: "Closures", skillId: "js", total: 3, completed: 1, percent: 33 },
    { id: "js.t2", title: "Scope", skillId: "js", total: 1, completed: 0, percent: 0 },
  ],
  hintUses: 2,
  retries: 1,
  lastActivityAt: "2026-12-21T10:00:00.000Z",
  ...over,
});

export const msg = (over: Partial<ChatMessage> & { seq: number }): ChatMessage => ({
  role: "user",
  content: "hello",
  status: "ok",
  clientMessageId: `c${over.seq}`,
  createdAt: "2026-12-23T21:04:00.000Z",
  ...over,
});
