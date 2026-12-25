import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../shell/Icon";
import { ConfirmDialog } from "../ConfirmDialog";
import { InlineRetry, btn, btnPrimary } from "./bits";
import { Md } from "./Markdown";
import { formatTime } from "../../lib/format";
import { clearMessages, COACH_LIMIT, coachProblem, getMessages, sendMessage, storedMessages, type ChatMessage, type CoachProblem } from "../../lib/practice";
import { errorMessage, isApiFailure } from "../../lib/api";

const COMPOSER_MAX_PX = 160;
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `m-${Date.now()}-${Math.random().toString(36).slice(2)}`);
const draftKey = (id: string) => `arc.draft.${id}`;
const readDraft = (id: string) => {
  try {
    return sessionStorage.getItem(draftKey(id)) ?? "";
  } catch {
    return "";
  }
};
const writeDraft = (id: string, v: string) => {
  try {
    if (v) sessionStorage.setItem(draftKey(id), v);
    else sessionStorage.removeItem(draftKey(id));
  } catch {
    /* storage unavailable: the draft just is not remembered */
  }
};

function problemText(p: { kind: CoachProblem; retryAfterSeconds?: number }): { title: string; body?: string } {
  switch (p.kind) {
    case "unavailable":
      return { title: "The coach is unavailable.", body: "Everything else on this page still works." };
    case "rate_limited":
      return { title: "Too many messages.", body: p.retryAfterSeconds ? `Try again in ${p.retryAfterSeconds} seconds.` : "Try again shortly." };
    case "timeout":
      return { title: "The coach took too long to answer.", body: "Your message is saved. Retry it." };
    case "daily_limit":
      return { title: "Daily message limit reached.", body: "Try again tomorrow." };
    case "busy":
      return { title: "The coach is still answering your last message." };
    case "full":
      return { title: "This conversation is full.", body: "Clear it to continue." };
    case "reused":
      return { title: "That message could not be sent.", body: "Send it again as a new message." };
    case "model":
      return { title: "The selected AI model is not available.", body: "Choose another model in Settings, then resend." };
    case "network":
      return { title: "Cannot reach the server.", body: "Check your connection and try again." };
    default:
      return { title: "That message could not be sent." };
  }
}

// Per-exercise coach. The draft lives in session storage and in this component, which stays mounted while the learner switches
// Statement / Coach / Solution, so an unsent message is never lost. ARC never sees or runs the learner's code.
export function Coach({ exerciseId, aiAvailable, onAuthError }: { exerciseId: string; aiAvailable: boolean; onAuthError?: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [aiOn, setAiOn] = useState(aiAvailable);
  const [draft, setDraft] = useState(() => readDraft(exerciseId));
  const [pending, setPending] = useState<{ id: string; content: string } | null>(null);
  const [problem, setProblem] = useState<{ kind: CoachProblem; retryAfterSeconds?: number } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [live, setLive] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();
  const noteId = useId();
  const clearBtn = useRef<HTMLButtonElement>(null);

  const reload = async (quiet = true) => {
    try {
      const r = await getMessages(exerciseId);
      setMessages(r.messages);
      setAiOn(r.aiAvailable);
      setLoadError(null);
      setLoaded(true);
      return r.messages;
    } catch (e) {
      if (!quiet || !loaded) setLoadError(errorMessage(e));
      setLoaded(true);
      return null;
    }
  };

  useEffect(() => {
    void reload(false);
    const on = () => document.visibilityState === "visible" && void reload();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exerciseId]);

  // Grows with the text up to COMPOSER_MAX_PX, then scrolls inside itself. Runs on every draft change, so clearing or sending resets it.
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_PX)}px`;
    el.style.overflowY = el.scrollHeight > COMPOSER_MAX_PX ? "auto" : "hidden";
  }, [draft]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [messages.length, pending]);

  const setDraftText = (v: string) => {
    setDraft(v);
    writeDraft(exerciseId, v);
  };

  const deliver = async (id: string, content: string, fromDraft: boolean) => {
    setProblem(null);
    setActionError(null);
    setPending({ id, content });
    if (fromDraft) setDraftText("");
    try {
      await sendMessage(exerciseId, id, content);
      const list = await reload();
      const reply = list?.filter((m) => m.role === "assistant").pop();
      if (reply) setLive(reply.status === "filtered" ? "The coach reply was filtered." : "The coach replied.");
    } catch (e) {
      const p = coachProblem(e);
      setProblem(p);
      const stored = storedMessages(e);
      if (stored) setMessages(stored);
      const list = await reload();
      // If the server never stored the message (service unavailable, busy, full), give the text back to the composer.
      const kept = (list ?? stored ?? []).some((m) => m.clientMessageId === id);
      if (!kept && fromDraft) {
        setDraft(content);
        writeDraft(exerciseId, content);
      }
      if (isApiFailure(e) && e.status === 401) onAuthError?.();
    } finally {
      setPending(null);
    }
  };

  const send = () => {
    const text = draft.trim();
    if (!text || text.length > COACH_LIMIT || pending) return;
    void deliver(newId(), text, true);
  };

  const confirmedClear = async () => {
    setClearing(true);
    setActionError(null);
    try {
      await clearMessages(exerciseId);
      setMessages([]);
      setProblem(null);
      setConfirmClear(false);
      requestAnimationFrame(() => clearBtn.current?.focus());
    } catch (e) {
      setConfirmClear(false);
      const p = coachProblem(e);
      setActionError(p.kind === "busy" ? "The coach is still answering your last message. Try clearing again in a moment." : `Could not clear the conversation. ${errorMessage(e)}`);
    } finally {
      setClearing(false);
    }
  };

  const over = draft.length > COACH_LIMIT;
  const busy = !!pending;
  const disabledReason = !aiOn ? "unavailable" : null;
  const shown = problem ?? (disabledReason ? { kind: "unavailable" as CoachProblem } : null);

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-arc-text-muted">Guides with questions. It cannot see or run your code.</p>
        <button ref={clearBtn} type="button" className={`${btn} !min-h-11 desktop:!min-h-8 desktop:text-xs`} aria-label="Clear conversation" disabled={messages.length === 0 || busy || clearing} onClick={() => setConfirmClear(true)}>
          Clear
        </button>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {live}
      </p>
      <div className="mt-3 max-h-[600px] space-y-3 overflow-y-auto pr-3 [scrollbar-gutter:stable]" role="log" aria-label="Conversation with the coach" tabIndex={0}>
        {!loaded && <p className="text-sm text-arc-text-muted">Loading conversation…</p>}
        {loadError && (
          <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-arc-text-muted">
            <span className="min-w-0 flex-1 basis-48">Could not load the conversation. {loadError}</span>
            <InlineRetry onClick={() => void reload(false)} />
          </div>
        )}
        {loaded && !loadError && messages.length === 0 && !pending && <p className="rounded-arc-card border border-dashed border-arc-border-strong p-4 text-sm text-arc-text-muted">No messages yet. Describe your approach or where you are stuck.</p>}
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={`u${m.seq}`} className="ml-auto max-w-[88%]">
              <p className="mb-1 text-right text-xs text-arc-text-muted">You</p>
              <div className="whitespace-pre-wrap break-words rounded-arc-card bg-arc-raised p-3 text-sm">{m.content}</div>
              {m.status === "failed" ? (
                <div className="mt-1 flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                  <span className="text-xs text-arc-danger">Not sent.</span>
                  <InlineRetry disabled={busy} onClick={() => m.clientMessageId && void deliver(m.clientMessageId, m.content, false)} />
                </div>
              ) : (
                <p className="mt-1 text-right text-xs text-arc-text-muted">Sent · {formatTime(m.createdAt)}</p>
              )}
            </div>
          ) : (
            <div key={`a${m.seq}`} className="max-w-[92%]">
              <p className="mb-1 text-xs text-arc-text-muted">Coach</p>
              {m.status === "filtered" ? (
                <p className="rounded-arc-card border border-arc-border-strong p-3 text-sm text-arc-text-muted">This reply was filtered and is not shown.</p>
              ) : (
                <div className="rounded-arc-card border border-arc-border bg-arc-surface p-3 text-sm">
                  <Md source={m.content} title="Coach reply" />
                </div>
              )}
            </div>
          )
        )}
        {pending && (
          <div className="ml-auto max-w-[88%]">
            <p className="mb-1 text-right text-xs text-arc-text-muted">You</p>
            <div className="whitespace-pre-wrap break-words rounded-arc-card bg-arc-raised p-3 text-sm">{pending.content}</div>
            <p className="mt-1 text-right text-xs text-arc-text-muted">Sending…</p>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {shown && (
        <div role="alert" id={noteId} className="mt-3 flex items-start gap-2 rounded-arc-button border border-arc-border-strong bg-arc-raised px-3.5 py-3 text-sm">
          <Icon name="alert" size={16} className="mt-0.5" />
          <p>
            <span className="font-medium">{problemText(shown).title}</span> <span className="text-arc-text-muted">{problemText(shown).body}</span>
          </p>
        </div>
      )}
      {actionError && (
        <p role="alert" className="mt-3 text-sm text-arc-danger">
          {actionError}
        </p>
      )}

      <div className="mt-3">
        <label htmlFor={inputId} className="text-xs text-arc-text-muted">
          Message the coach
        </label>
        <textarea
          id={inputId}
          ref={areaRef}
          value={draft}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              send();
            }
          }}
          rows={3}
          placeholder="Ask about your approach…"
          aria-describedby={shown ? noteId : undefined}
          className="mt-1 max-h-40 w-full resize-none break-words rounded-arc-control border border-arc-border-strong bg-arc-ground p-3 text-base text-arc-text placeholder:text-arc-text-muted"
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className={`text-xs tabular-nums ${over ? "text-arc-danger" : "text-arc-text-muted"}`} aria-live="polite">
            {draft.length.toLocaleString("en-US")} / {COACH_LIMIT.toLocaleString("en-US")}
          </span>
          <button type="button" className={btnPrimary} onClick={send} disabled={!draft.trim() || over || busy || !aiOn}>
            <Icon name="send" size={15} /> Send
          </button>
        </div>
      </div>
      {confirmClear && (
        <ConfirmDialog title="Clear this conversation?" confirmLabel="Clear conversation" onCancel={() => setConfirmClear(false)} onConfirm={() => void confirmedClear()} busy={clearing}>
          Messages are removed. Completion, hints and retries are kept.
        </ConfirmDialog>
      )}
    </div>
  );
}
