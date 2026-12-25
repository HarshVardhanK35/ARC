import type { AppConfig } from "../config/env";
import { AppSetting } from "../models/AppSetting";

// Dynamic Groq model discovery and the persisted model choice. No model ids are hardcoded: compatibility comes from the
// provider's own metadata (active flag, input/output modalities, context window). One heuristic remains and is documented:
// safety-classifier models advertise text in/out like chat models, so ids containing "guard" are excluded.
export const MIN_CONTEXT_TOKENS = 8192;
const SETTING_KEY = "ai.model";
const CACHE_MS = 5 * 60_000;

export interface ModelInfo {
  id: string;
  name: string;
  owner: string | null;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  compatible: boolean;
  reason?: string;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const strs = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null);

export function classifyModel(raw: unknown): ModelInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.id !== "string" || !m.id) return null;
  const info: ModelInfo = {
    id: m.id,
    name: typeof m.name === "string" && m.name ? m.name : m.id,
    owner: typeof m.owned_by === "string" ? m.owned_by : null,
    contextWindow: num(m.context_window) ?? num(m.context_length),
    maxOutputTokens: num(m.max_completion_tokens) ?? num(m.max_output_length),
    compatible: false,
  };
  const input = strs(m.input_modalities);
  const output = strs(m.output_modalities);
  const no = (reason: string) => ({ ...info, reason });
  if (m.active === false) return no("not active");
  if (!input || !output) return no("provider metadata does not state input and output types");
  if (!input.includes("text")) return no("does not accept text");
  if (output.length !== 1 || output[0] !== "text") return no(`produces ${output.join(", ") || "nothing"}, not text`);
  if (info.contextWindow === null) return no("context window unknown");
  if (info.contextWindow < MIN_CONTEXT_TOKENS) return no(`context window ${info.contextWindow} is below ${MIN_CONTEXT_TOKENS}`);
  if (/guard/i.test(info.id)) return no("safety classifier, not a coaching model");
  return { ...info, compatible: true };
}

export class ModelError extends Error {
  constructor(public readonly code: "models_unavailable" | "invalid_model" | "model_incompatible", message: string, public readonly status: number) {
    super(message);
  }
}

export interface Selection {
  id: string | null;
  source: "setting" | "default" | null;
}

export function createModelService(config: AppConfig, fetchImpl: typeof fetch = fetch) {
  let cache: { at: number; models: ModelInfo[] } | null = null;

  async function discover(force = false): Promise<ModelInfo[]> {
    if (!config.ai.apiKey) throw new ModelError("models_unavailable", "The AI coach is not configured on the server.", 503);
    if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.models;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.ai.timeoutMs);
    try {
      const res = await fetchImpl(`${config.ai.baseUrl}/models`, { headers: { Authorization: `Bearer ${config.ai.apiKey}` }, signal: controller.signal });
      if (!res.ok) throw new ModelError("models_unavailable", "Could not load the model list from Groq.", 503);
      const data: any = await res.json();
      const models = (Array.isArray(data?.data) ? data.data : []).map(classifyModel).filter((x: ModelInfo | null): x is ModelInfo => !!x).sort((a: ModelInfo, b: ModelInfo) => a.id.localeCompare(b.id));
      cache = { at: Date.now(), models };
      return models;
    } catch (e) {
      if (e instanceof ModelError) throw e;
      throw new ModelError("models_unavailable", "Could not load the model list from Groq.", 503);
    } finally {
      clearTimeout(timer);
    }
  }

  // The stored choice wins; GROQ_MODEL is only the initial default. Never a silent fallback to a different model.
  async function selected(): Promise<Selection> {
    const doc = await AppSetting.findOne({ key: SETTING_KEY }).lean<{ value: string }>();
    if (doc?.value) return { id: doc.value, source: "setting" };
    if (config.ai.model) return { id: config.ai.model, source: "default" };
    return { id: null, source: null };
  }

  async function select(id: string): Promise<ModelInfo> {
    const models = await discover(true);
    const found = models.find((m) => m.id === id);
    if (!found) throw new ModelError("invalid_model", "That model is not available to this account.", 400);
    if (!found.compatible) throw new ModelError("model_incompatible", `That model cannot be used for coaching: ${found.reason}.`, 400);
    await AppSetting.findOneAndUpdate({ key: SETTING_KEY }, { $set: { value: id } }, { upsert: true });
    return found;
  }

  return { discover, selected, select, forget: () => (cache = null) };
}
export type ModelService = ReturnType<typeof createModelService>;
