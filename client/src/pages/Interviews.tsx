import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { InlineRetry, SelectBox, Tag, btn, btnPrimary, selectClass } from "../components/practice/bits";
import { PracticeTabs } from "../components/practice/PracticeTabs";
import { useFetch } from "../hooks/useFetch";
import { errorMessage, isApiFailure } from "../lib/api";
import { formatDateIst } from "../lib/format";
import { createInterview, getEligibility, listInterviews, levelLabel } from "../lib/interviews";
import { LoadingNote } from "./Curriculum";

const field = "min-h-11 w-full rounded-arc-control border border-arc-border-strong bg-arc-surface pl-3 text-sm text-arc-text desktop:min-h-10";

export default function Interviews() {
  const nav = useNavigate();
  const elig = useFetch(getEligibility, "interview-eligibility", { refreshOnVisible: true });
  const hist = useFetch(listInterviews, "interview-history", { refreshOnVisible: true });
  const [skillId, setSkillId] = useState("");
  const [level, setLevel] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const e = elig.status === "ready" ? elig.data : null;
  const chosen = e?.skills.find((s) => s.id === (skillId || e.skills[0]?.id));

  const start = async () => {
    if (!chosen) return;
    setBusy(true);
    setErr(null);
    try {
      nav(`/practice/interviews/${(await createInterview(chosen.id, level)).id}`);
    } catch (x) {
      if (isApiFailure(x) && x.code === "interview_active" && typeof (x.body as { detail?: { sessionId?: string } } | undefined)?.detail?.sessionId === "string") nav(`/practice/interviews/${(x.body as { detail: { sessionId: string } }).detail.sessionId}`);
      else setErr(errorMessage(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Practice" docTitle="Interviews" subtitle="AI-assisted interview practice for the skills you have completed. A learning activity: nothing here blocks your progress." />
      <PracticeTabs />
      {elig.status === "loading" && <LoadingNote what="interviews" />}
      {elig.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">Could not load interviews</h2>
          <p className="mt-2 text-sm text-arc-text-muted">{elig.message} Check your connection and try again.</p>
          <div className="mt-3"><InlineRetry onClick={elig.retry} /></div>
        </section>
      )}
      {e && (
        <>
          {e.activeSession && (
            <section aria-label="Interview in progress" className="mb-5 flex flex-wrap items-center gap-3 rounded-arc-card border border-arc-border-strong bg-arc-raised p-4">
              <p className="min-w-0 flex-1 basis-56 text-sm"><span className="font-semibold">Interview in progress:</span> {e.activeSession.skillTitle}, {levelLabel(e.activeSession.startLevel)}</p>
              <Link to={`/practice/interviews/${e.activeSession.id}`} className={`${btnPrimary} max-[767px]:w-full`}>Continue interview</Link>
            </section>
          )}
          {!e.aiAvailable && <p role="status" className="mb-4 text-sm text-arc-text-muted">The AI interviewer is not available right now (no model selected or the service is off). You can read earlier interviews; new answers need the AI.</p>}
          {e.skills.length === 0 ? (
            <EmptyState title="No interviews unlocked yet">Interview practice unlocks for a skill when its progression milestone is completed (the full syllabus for P0 skills, Job Readiness for P1 and P2). {e.lockedCount} skills are still locked. Practice never blocks progress.</EmptyState>
          ) : (
            <section aria-label="Start an interview" className="mb-6 rounded-arc-card border border-arc-border bg-arc-surface p-5 max-[767px]:p-4">
              <h2 className="font-display text-lg font-semibold">Start an interview</h2>
              <p className="mt-1 text-sm text-arc-text-muted">One question at a time, with follow-ups based on your answers. Hints are allowed and counted. Text only: type your answers.</p>
              <div className="mt-4 grid gap-4 tablet:grid-cols-2">
                <label className="block text-xs text-arc-text-muted">
                  Skill
                  <SelectBox className="mt-1">
                    <select className={`${field} ${selectClass} truncate`} value={chosen?.id ?? ""} onChange={(ev) => { setSkillId(ev.target.value); setLevel(1); }}>
                      {e.skills.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.priority})</option>)}
                    </select>
                  </SelectBox>
                </label>
                <label className="block text-xs text-arc-text-muted">
                  Starting level
                  <SelectBox className="mt-1">
                    <select className={`${field} ${selectClass}`} value={level} onChange={(ev) => setLevel(Number(ev.target.value))}>
                      {(chosen?.levels ?? [1]).map((l) => <option key={l} value={l}>{levelLabel(l)}{l === 1 ? ": fundamentals" : l === 2 ? ": practical and internals" : ": advanced reasoning and trade-offs"}</option>)}
                    </select>
                  </SelectBox>
                </label>
              </div>
              {err && <p role="alert" className="mt-3 text-sm text-arc-danger">{err}</p>}
              <button type="button" className={`${btnPrimary} mt-4 max-[767px]:w-full`} disabled={busy || !chosen || !!e.activeSession} onClick={() => void start()}>{busy ? "Starting…" : "Start interview"}</button>
              {e.activeSession && <p className="mt-2 text-xs text-arc-text-muted">Finish your current interview first.</p>}
              <p className="mt-3 text-xs text-arc-text-muted">{e.lockedCount > 0 ? `${e.lockedCount} more skills unlock as you complete them.` : ""}</p>
            </section>
          )}
        </>
      )}
      <section aria-label="Interview history">
        <h2 className="mb-2 font-display text-lg font-semibold">History</h2>
        {hist.status === "loading" && <LoadingNote what="history" />}
        {hist.status === "error" && <div role="alert" className="flex items-center gap-3 text-sm text-arc-text-muted">Could not load history. <InlineRetry onClick={hist.retry} /></div>}
        {hist.status === "ready" && hist.data.length === 0 && <p className="text-sm text-arc-text-muted">No interviews yet.</p>}
        {hist.status === "ready" && hist.data.length > 0 && (
          <ul className="overflow-hidden rounded-arc-card border border-arc-border bg-arc-surface">
            {hist.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-arc-border px-4 py-3 first:border-t-0">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-display text-[14.5px] font-semibold break-words">{s.skillTitle}</p>
                  <p className="mt-0.5 text-xs text-arc-text-muted">{levelLabel(s.startLevel)} · {s.answers} answers · {s.hintsUsed} hints · {formatDateIst(s.startedAt)}</p>
                </div>
                <Tag dashed={s.status === "active"}>{s.status === "active" ? "In progress" : "Finished"}</Tag>
                <Link to={`/practice/interviews/${s.id}`} className={btn} aria-label={`${s.status === "active" ? "Continue" : "Review"} ${s.skillTitle} interview`}>{s.status === "active" ? "Continue" : "Review"}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
