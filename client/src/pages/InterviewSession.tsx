import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PageHeader } from "../components/PageHeader";
import { InlineRetry, btn, btnPrimary } from "../components/practice/bits";
import { Md } from "../components/practice/Markdown";
import { useFetch } from "../hooks/useFetch";
import { errorMessage, isApiFailure } from "../lib/api";
import { finishInterview, getInterview, levelLabel, newId, sendInterviewStep, type InterviewMessage, type InterviewSession as Session } from "../lib/interviews";
import { withSavedNote } from "../lib/format";
import { LoadingNote } from "./Curriculum";

const MAX = 4000;
type Pending = { action: "begin" | "answer" | "hint"; id: string; content?: string };

export default function InterviewSession() {
  const { sessionId = "" } = useParams();
  const state = useFetch(() => getInterview(sessionId), `interview:${sessionId}`);
  const [session, setSession] = useState<Session | null>(null);
  const [messages, setMessages] = useState<InterviewMessage[]>([]);
  const [aiOn, setAiOn] = useState(true);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [failed, setFailed] = useState<Pending | null>(null); // the exact request to resend (same id) after a failure
  const [confirmFinish, setConfirmFinish] = useState(false);
  const live = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status === "ready") {
      setSession(state.data.session);
      setMessages(state.data.messages);
      setAiOn(state.data.aiAvailable);
    }
  }, [state.status === "ready" ? state.data : null]); // eslint-disable-line react-hooks/exhaustive-deps

  const merge = (incoming: InterviewMessage[]) =>
    setMessages((cur) => {
      const m = new Map(cur.map((x) => [x.seq, x]));
      for (const x of incoming) m.set(x.seq, x);
      return [...m.values()].sort((a, b) => a.seq - b.seq);
    });

  const run = async (p: Pending) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await sendInterviewStep(sessionId, p.action, p.id, p.content);
      setSession(r.session);
      merge(r.messages);
      setFailed(null);
      if (p.action === "answer") setDraft("");
    } catch (e) {
      setFailed(p);
      setErr(errorMessage(e));
      const body = isApiFailure(e) ? e.body : undefined;
      if (body && Array.isArray(body.messages)) merge(body.messages as InterviewMessage[]);
      if (isApiFailure(e) && e.status === 409) state.refresh();
    } finally {
      setBusy(false);
    }
  };
  const finish = async () => {
    setConfirmFinish(false);
    setBusy(true);
    setErr(null);
    try {
      setSession(await finishInterview(sessionId));
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const shown = messages.filter((m) => m.kind !== "hint_request" && m.status === "ok" && !(m.kind === "begin"));
  const active = session?.status === "active";
  const canAnswer = active && session?.awaiting === "answer";
  const hintsLeft = session ? session.maxHintsPerQuestion : 3;
  const hintsOnThisQuestion = (() => {
    const lastQ = [...messages].reverse().find((m) => m.status === "ok" && (m.kind === "question" || m.kind === "followup"));
    return messages.filter((m) => m.kind === "hint_request" && m.status === "ok" && m.seq > (lastQ?.seq ?? 0)).length;
  })();

  return (
    <>
      <PageHeader title={session ? `${session.skillTitle} interview` : "Interview"} subtitle={session ? `${levelLabel(session.startLevel)} start · up to level ${session.maxLevel} · text only` : undefined}>
        <Link to="/practice/interviews" className={btn}>All interviews</Link>
      </PageHeader>
      {state.status === "loading" && <LoadingNote what="interview" />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">{state.httpStatus === 404 ? "This interview is not available." : "Could not load the interview"}</h2>
          {state.httpStatus !== 404 && <p className="mt-2 text-sm text-arc-text-muted">{state.message} Check your connection and try again.</p>}
          <div className="mt-3">{state.httpStatus === 404 ? <Link to="/practice/interviews" className={btn}>Back to interviews</Link> : <InlineRetry onClick={state.retry} />}</div>
        </section>
      )}
      {session && (
        <>
          <div ref={live} role="log" aria-live="polite" aria-label="Interview conversation" className="mb-5 space-y-3">
            {shown.length === 0 && <p className="text-sm text-arc-text-muted">{session.awaiting === "begin" ? "Start when you are ready. The interviewer asks one question at a time." : "No messages yet."}</p>}
            {shown.map((m) => (
              <div key={m.seq} className={`rounded-arc-card border p-4 ${m.role === "learner" ? "border-arc-border bg-arc-surface" : "border-arc-border-strong bg-arc-raised"}`}>
                <p className="mb-1 text-xs text-arc-text-muted">
                  {m.role === "learner" ? "You" : m.kind === "hint" ? "Hint" : m.kind === "closing" ? "Interviewer" : m.kind === "followup" ? "Interviewer · follow-up" : "Interviewer"}
                  {m.difficulty ? ` · ${levelLabel(m.difficulty)}` : ""}
                </p>
                {m.role === "learner" ? <p className="break-words whitespace-pre-wrap text-sm">{m.content}</p> : <Md source={m.content} title="Interviewer message" />}
              </div>
            ))}
            {failed?.action === "answer" && <div className="rounded-arc-card border border-arc-border bg-arc-surface p-4"><p className="mb-1 text-xs text-arc-text-muted">You · not sent</p><p className="break-words whitespace-pre-wrap text-sm">{failed.content}</p></div>}
          </div>
          {err && (
            <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-arc-card border border-arc-danger/60 bg-arc-surface p-4 text-sm">
              <span className="min-w-0 flex-1 basis-56">{failed ? withSavedNote(err, "Your text is saved.") : err}</span>
              {failed && <InlineRetry disabled={busy} onClick={() => void run(failed)} />}
            </div>
          )}
          {!aiOn && active && <p role="status" className="mb-4 text-sm text-arc-text-muted">The AI interviewer is not available right now. Your interview is saved; return later.</p>}
          {session.awaiting === "begin" && active && <button type="button" className={`${btnPrimary} max-[767px]:w-full`} disabled={busy} onClick={() => void run({ action: "begin", id: newId() })}>{busy ? "Starting…" : "Start interview"}</button>}
          {canAnswer && (
            <section aria-label="Answer controls">
              <label className="block text-xs text-arc-text-muted" htmlFor="ans">Your answer ({session.answers} of {session.maxAnswers} answered)</label>
              <textarea id="ans" className="mt-1 min-h-32 w-full rounded-arc-control border border-arc-border-strong bg-arc-surface p-3 text-sm text-arc-text" value={draft} maxLength={MAX} onChange={(e) => setDraft(e.target.value)} disabled={busy} />
              <p className="mt-1 text-xs text-arc-text-muted">{draft.length} / {MAX}</p>
              <div className="mt-3 flex flex-wrap gap-2 max-[767px]:flex-col">
                <button type="button" className={btnPrimary} disabled={busy || draft.trim().length === 0} onClick={() => void run({ action: "answer", id: newId(), content: draft.trim() })}>{busy ? "Waiting…" : "Send answer"}</button>
                <button type="button" className={btn} disabled={busy || hintsOnThisQuestion >= hintsLeft} onClick={() => void run({ action: "hint", id: newId() })}>Hint ({hintsOnThisQuestion} of {hintsLeft} used for this question)</button>
              </div>
            </section>
          )}
          {session.awaiting === "closed" && active && <p className="mb-3 text-sm text-arc-text-muted">That was the last question. Finish the interview to get your feedback.</p>}
          {active && session.awaiting !== "begin" && (
            <div className="mt-5">
              <button type="button" className={btn} disabled={busy} onClick={() => setConfirmFinish(true)}>Finish interview and get feedback</button>
            </div>
          )}
          {!active && (
            <section aria-label="Interview feedback" className="mt-2 rounded-arc-card border border-arc-border bg-arc-surface p-5 max-[767px]:p-4">
              <h2 className="font-display text-lg font-semibold">Feedback</h2>
              {session.feedback ? (
                <>
                  <p className="mt-2 text-sm">{session.feedback.summary}</p>
                  {([["Strengths", session.feedback.strengths], ["Gaps", session.feedback.gaps], ["Suggestions", session.feedback.suggestions], ["Topics to revisit", session.feedback.topicsToRevisit]] as const).map(([h, items]) => items.length > 0 && (
                    <div key={h} className="mt-4">
                      <h3 className="text-sm font-semibold">{h}</h3>
                      <ul className="mt-1 list-disc pl-5 text-sm text-arc-text-nav">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
                    </div>
                  ))}
                  <p className="mt-4 text-xs text-arc-text-muted">{session.answers} answers · {session.hintsUsed} hints used. This is practice feedback, not a score or a pass mark.</p>
                </>
              ) : <p className="mt-2 text-sm text-arc-text-muted">No answers were given, so there is no feedback.</p>}
            </section>
          )}
        </>
      )}
      {confirmFinish && (
        <ConfirmDialog title="Finish this interview?" confirmLabel="Finish and get feedback" onCancel={() => setConfirmFinish(false)} onConfirm={() => void finish()}>
          You will get detailed feedback and cannot answer more questions in this interview. Your answers stay in your history.
        </ConfirmDialog>
      )}
    </>
  );
}
