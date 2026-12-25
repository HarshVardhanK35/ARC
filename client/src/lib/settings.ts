import { api, type ApiFailure } from "./api";

export interface AiModel {
  id: string;
  name: string;
  owner: string | null;
  contextWindow: number | null;
  maxOutputTokens: number | null;
}
export type SelectedStatus = "none" | "ok" | "not_listed" | "incompatible" | "unknown" | "no_key";
export interface AiSettings {
  keyConfigured: boolean;
  selectedModel: string | null;
  source: "setting" | "default" | null;
  defaultModel: string | null;
  models: AiModel[];
  excluded: { id: string; reason: string }[];
  selectedStatus: SelectedStatus;
  discoveryError: string | null;
}

const bad = (): ApiFailure => ({ status: 200, code: "bad_response", message: "The server sent an unexpected response." });

export async function getAiSettings(refresh = false): Promise<AiSettings> {
  const d = await api.get<unknown>(`/settings/ai${refresh ? "?refresh=1" : ""}`);
  if (!d || typeof d !== "object" || !Array.isArray((d as AiSettings).models)) throw bad();
  return d as AiSettings;
}

export const selectAiModel = (model: string) => api.put<{ selectedModel: string }>("/settings/ai/model", { model });
