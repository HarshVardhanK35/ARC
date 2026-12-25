import { useEffect, useId, useState } from "react";
import { useFetch } from "../hooks/useFetch";
import { errorMessage } from "../lib/api";
import { getAiSettings, selectAiModel, type AiModel, type AiSettings } from "../lib/settings";
import { InlineRetry, SelectBox, btn, btnPrimary, selectClass } from "./practice/bits";

const size = (n: number | null) => (n ? `${Math.round(n / 1024).toLocaleString("en-US")}k context` : "context unknown");
const label = (m: AiModel) => `${m.name === m.id ? m.id : `${m.name} (${m.id})`} · ${size(m.contextWindow)}`;

const STATUS: Record<string, string> = {
  none: "No model is selected. The AI coach stays unavailable until you choose one. Practice, hints and completion still work.",
  not_listed: "The selected model is not available to this account any more. Choose another model.",
  incompatible: "The selected model cannot be used for coaching. Choose another model.",
  unknown: "Could not check the selected model right now.",
};

// Settings > AI coach. The list comes from the provider's own model list (nothing hardcoded); only models that accept and
// produce text and have enough context are offered. The choice is stored on the server and never switches by itself.
export function AiModelSettings() {
  const name = useId();
  const state = useFetch(() => getAiSettings(), "ai-settings");
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [override, setOverride] = useState<AiSettings | null>(null);
  const data = override ?? (state.status === "ready" ? state.data : null);

  useEffect(() => {
    if (data) setChoice(data.models.some((m) => m.id === data.selectedModel) ? (data.selectedModel as string) : "");
  }, [data?.selectedModel, data?.models.length]);

  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      await selectAiModel(choice);
      setOverride(await getAiSettings());
      setNote({ kind: "ok", text: "Model saved." });
    } catch (e) {
      setNote({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const refresh = async () => {
    setBusy(true);
    setNote(null);
    try {
      setOverride(await getAiSettings(true));
    } catch (e) {
      setNote({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={`${name}-h`} className="mb-6 rounded-arc-card border border-arc-border bg-arc-surface p-6 tablet:p-8">
      <h2 id={`${name}-h`} className="text-base font-medium">AI coach</h2>
      {state.status === "loading" && !data && <p role="status" className="mt-3 text-sm text-arc-text-muted">Loading models…</p>}
      {state.status === "error" && !data && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-arc-text-muted">
          <span className="min-w-0 flex-1 basis-48">Could not load the AI settings. {state.message}</span>
          <InlineRetry onClick={state.retry} />
        </div>
      )}
      {data && !data.keyConfigured && <p className="mt-3 text-sm text-arc-text-muted">The AI coach is not configured on the server. Practice, hints and completion still work.</p>}
      {data && data.keyConfigured && (
        <div className="mt-4">
          <label htmlFor={`${name}-m`} className="text-sm font-medium text-arc-text">
            Model
          </label>
          <p id={`${name}-help`} className="mt-1 text-sm text-arc-text-muted">
            Models available to ARC&apos;s Groq account that work for text coaching. Your choice is saved and ARC never switches models on its own.
          </p>
          <div className="mt-3 flex flex-col gap-3 tablet:flex-row tablet:items-center">
            <SelectBox className="w-full max-w-xl">
            <select id={`${name}-m`} aria-describedby={`${name}-help`} value={choice} onChange={(e) => setChoice(e.target.value)} disabled={busy || data.models.length === 0} className={`${selectClass} min-h-11 w-full rounded-arc-control border border-arc-border-strong bg-arc-surface pl-3 text-sm text-arc-text`}>
              <option value="">{data.models.length === 0 ? "No models available" : "Choose a model"}</option>
              {data.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {label(m)}
                </option>
              ))}
            </select>
            </SelectBox>
            <button type="button" className={btnPrimary} disabled={busy || !choice || choice === data.selectedModel && data.source === "setting"} onClick={() => void save()}>
              Save model
            </button>
            <button type="button" className={btn} disabled={busy} onClick={() => void refresh()}>
              Refresh list
            </button>
          </div>
          <p className="mt-3 text-sm text-arc-text-muted" aria-live="polite">
            {data.selectedModel ? (
              <>
                Current model: <span className="text-arc-text">{data.selectedModel}</span> ({data.source === "setting" ? "your choice" : "server default"}).
              </>
            ) : null}{" "}
            {data.selectedStatus !== "ok" && data.selectedStatus !== "no_key" ? STATUS[data.selectedStatus] : ""}
          </p>
          {data.discoveryError && <p role="alert" className="mt-2 text-sm text-arc-danger">{data.discoveryError}</p>}
          {note && (
            <p role={note.kind === "error" ? "alert" : "status"} className={`mt-2 text-sm ${note.kind === "error" ? "text-arc-danger" : "text-arc-text"}`}>
              {note.text}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
