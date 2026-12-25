import { configure, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { coachProblem } from "../lib/practice";
import type { AiSettings } from "../lib/settings";
import { DESKTOP, setViewport } from "./viewport";
import { calls, err, installServer, ok, renderAt } from "./practiceHelpers";

beforeAll(() => configure({ asyncUtilTimeout: 3000 }));
beforeEach(() => setViewport(DESKTOP));
afterEach(() => vi.unstubAllGlobals());

const model = (id: string, ctx = 131072) => ({ id, name: id, owner: "Acme", contextWindow: ctx, maxOutputTokens: 8192 });
const base = (over: Partial<AiSettings> = {}): AiSettings => ({
  keyConfigured: true, selectedModel: null, source: null, defaultModel: null, models: [model("gpt-a"), model("qwen-b", 262144)], excluded: [{ id: "whisper", reason: "does not accept text" }], selectedStatus: "none", discoveryError: null, ...over,
});

describe("Settings: AI coach model", () => {
  it("lists only the offered models, saves the choice, and reloads the saved state", async () => {
    let current = base();
    installServer((m, p, body) => {
      if (p.startsWith("/settings/ai/model") && m === "PUT") {
        current = base({ selectedModel: body.model, source: "setting", selectedStatus: "ok" });
        return ok({ selectedModel: body.model });
      }
      return p.startsWith("/settings/ai") ? ok(current) : undefined;
    });
    renderAt("/settings");
    const select = (await screen.findByLabelText("Model")) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["", "gpt-a", "qwen-b"]);
    expect(screen.getByText(/No model is selected/)).toBeInTheDocument();
    expect(screen.queryByText(/whisper/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save model" })).toBeDisabled();
    await userEvent.selectOptions(select, "qwen-b");
    await userEvent.click(screen.getByRole("button", { name: "Save model" }));
    expect(await screen.findByText("Model saved.")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ model: "qwen-b" });
    expect(await screen.findByText(/Current model:/)).toHaveTextContent("qwen-b (your choice)");
    expect((screen.getByLabelText("Model") as HTMLSelectElement).value).toBe("qwen-b");
  });

  it("shows a server rejection without claiming success", async () => {
    installServer((m, p) => (m === "PUT" ? err(400, "model_incompatible", "That model cannot be used for coaching: not active.") : p.startsWith("/settings/ai") ? ok(base()) : undefined));
    renderAt("/settings");
    await userEvent.selectOptions(await screen.findByLabelText("Model"), "gpt-a");
    await userEvent.click(screen.getByRole("button", { name: "Save model" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("cannot be used for coaching");
    expect(screen.queryByText("Model saved.")).not.toBeInTheDocument();
  });

  it("warns about a selected model that is gone, and never switches it", async () => {
    installServer((m, p) => (p.startsWith("/settings/ai") ? ok(base({ selectedModel: "old-model", source: "setting", selectedStatus: "not_listed" })) : undefined));
    renderAt("/settings");
    expect(await screen.findByText(/no longer available to this account|not available to this account any more/)).toBeInTheDocument();
    expect(screen.getByText(/Current model:/)).toHaveTextContent("old-model");
    expect((screen.getByLabelText("Model") as HTMLSelectElement).value).toBe("");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("explains an unconfigured server and a failed model list", async () => {
    installServer((m, p) => (p.startsWith("/settings/ai") ? ok(base({ keyConfigured: false, models: [], selectedStatus: "no_key" })) : undefined));
    const a = renderAt("/settings");
    expect(await screen.findByText(/not configured on the server/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Model")).not.toBeInTheDocument();
    a.unmount();
    vi.unstubAllGlobals();
    installServer((m, p) => (p.startsWith("/settings/ai") ? ok(base({ models: [], selectedStatus: "unknown", discoveryError: "Could not load the model list from Groq." })) : undefined));
    renderAt("/settings");
    expect(await screen.findByText("Could not load the model list from Groq.")).toBeInTheDocument();
    expect(screen.getByLabelText("Model")).toBeDisabled();
  });

  it("never renders anything that looks like a key", async () => {
    installServer((m, p) => (p.startsWith("/settings/ai") ? ok(base()) : undefined));
    renderAt("/settings");
    await screen.findByLabelText("Model");
    await waitFor(() => expect(document.body.textContent).not.toMatch(/gsk_|api key|bearer/i));
  });
});

describe("coach: model problems", () => {
  it("maps both model error codes to the model state", () => {
    expect(coachProblem({ status: 503, code: "ai_model_unavailable", message: "x" }).kind).toBe("model");
    expect(coachProblem({ status: 503, code: "ai_no_model", message: "x" }).kind).toBe("model");
  });
});

describe("Settings: inline Retry (UI-08 retry visibility)", () => {
  it("uses the shared outlined Retry button when the AI settings cannot load", async () => {
    let fail = true;
    installServer((m, p) => (p.startsWith("/settings/ai") ? (fail ? err(500, "server_error") : ok(base())) : undefined));
    renderAt("/settings");
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(retry.className).toMatch(/border /);
    expect(retry.className).toMatch(/min-h-11/);
    expect(retry.querySelector("svg")).not.toBeNull();
    fail = false;
    await userEvent.click(retry);
    expect(await screen.findByLabelText("Model")).toBeInTheDocument();
  });
});

describe("select chevron padding", () => {
  it("uses a custom chevron with right padding instead of the browser arrow", async () => {
    installServer((m, p) => (p.startsWith("/settings/ai") ? ok(base()) : undefined));
    renderAt("/settings");
    const select = await screen.findByLabelText("Model");
    expect(select.className).toMatch(/appearance-none/);
    expect(select.className).toMatch(/pr-10/);
    expect(select.parentElement!.querySelector("svg")).not.toBeNull();
  });
});
