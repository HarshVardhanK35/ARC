import { useId, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { DateDialog } from "../components/schedule/DateDialog";
import { Icon } from "../components/shell/Icon";
import { Md } from "../components/practice/Markdown";
import { InlineRetry, Tag, btn, btnPrimary, linkClass } from "../components/practice/bits";
import { useBreakpoint } from "../hooks/useBreakpoint";
import { useFocus } from "../context/FocusContext";
import { useFetch } from "../hooks/useFetch";
import { useRevisionSummary } from "../hooks/useRevisionSummary";
import { errorMessage } from "../lib/api";
import { formatDateIst, formatDay } from "../lib/format";
import { stickyBottom } from "../lib/layout";
import { completeRevision, getRevision, lateText, rescheduleRevision, type RevisionDetail } from "../lib/schedule";
import { failureCode } from "../lib/progress";
import { LoadingNote } from "./Curriculum";

function Answer({ n, q, a, open, onToggle }: { n: number; q: string; a: string; open: boolean; onToggle: () => void }) {
  const id = useId();
  return (
    <li className="rounded-arc-card border border-arc-border bg-arc-surface p-4">
      <div className="flex gap-2">
        <span className="font-display font-semibold">{n}.</span>
        <div className="min-w-0 flex-1 text-[15px]">
          <Md source={q} title={`Question ${n}`} />
        </div>
      </div>
      <button type="button" className={`${btn} mt-2`} aria-expanded={open} aria-controls={id} onClick={onToggle}>
        {open ? "Hide answer" : "Show answer"}
      </button>
      <div id={id} hidden={!open} className="mt-3 border-t border-arc-border pt-3 text-[15px]">
        <Md source={a} title={`Answer ${n}`} />
      </div>
    </li>
  );
}

function Session({ d, reload }: { d: RevisionDetail; reload: (next?: RevisionDetail) => void }) {
  const bp = useBreakpoint();
  const { focus } = useFocus();
  const { refresh } = useRevisionSummary();
  const questions = d.revision?.questions ?? [];
  const [shown, setShown] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [move, setMove] = useState(false);
  const [moveErr, setMoveErr] = useState<string | null>(null);
  const mobile = bp === "mobile";
  const open = d.state === "overdue" || d.state === "due" || d.state === "upcoming";

  const complete = async () => {
    setBusy(true);
    setNote(null);
    try {
      reload(await completeRevision(d.id));
      refresh();
    } catch (e) {
      setNote(failureCode(e) === "suspended" ? "This revision is suspended. Refreshed." : `Could not save. ${errorMessage(e)} The revision is still open.`);
      if (failureCode(e) === "suspended") reload();
    } finally {
      setBusy(false);
    }
  };
  const reschedule = async (date: string) => {
    setBusy(true);
    setMoveErr(null);
    try {
      reload(await rescheduleRevision(d.id, date));
      refresh();
      setMove(false);
    } catch (e) {
      setMoveErr(`Could not save. ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const status =
    d.state === "overdue" ? <span className="inline-flex items-center gap-1.5 font-semibold text-arc-danger"><Icon name="alert" size={15} /> Overdue · {lateText(d.daysLate)}</span>
    : d.state === "due" ? <span className="font-semibold">Due today · {formatDay(d.dueDate)}</span>
    : d.state === "completed" ? <span className="inline-flex items-center gap-1.5"><Icon name="check" size={15} /> Completed {formatDateIst(d.completedAt)}</span>
    : d.state === "suspended" ? <span className="inline-flex items-center gap-1.5"><Icon name="pause" size={15} /> Suspended</span>
    : <span>Due {formatDay(d.dueDate)}</span>;

  return (
    <>
      <p className="mb-3 text-sm">
        <Link to="/revision" className={`${linkClass} inline-flex min-h-8 items-center gap-1.5`}>
          <Icon name="arrowL" size={14} /> Revision
        </Link>
      </p>
      <PageHeader title={d.topic.title} subtitle={`${d.skill.title} · Revision ${d.cycle} of 6 · Due ${formatDay(d.dueDate)}`}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {status}
          {d.rescheduled && <Tag dashed icon="moved">Rescheduled · originally {formatDay(d.originalDueDate)}</Tag>}
        </div>
      </PageHeader>
      {d.state === "suspended" && (
        <p role="note" className="mb-4 flex items-start gap-2 rounded-arc-button border border-arc-border-strong bg-arc-raised px-3.5 py-3 text-sm">
          <Icon name="pause" size={15} className="mt-0.5" />
          <span>
            This revision is suspended because the lesson is marked as not completed.{" "}
            <Link to={`/learning/${d.links.lesson.skillId}/${d.links.lesson.topicId}`} className={linkClass}>
              Open the lesson
            </Link>
          </span>
        </p>
      )}
      <div className="max-w-[760px] space-y-7">
        {d.revision ? (
          <>
            <section aria-label="Key concepts">
              <h2 className="mb-2 font-display text-[22px] font-semibold">Key concepts</h2>
              <Md source={d.revision.keyConcepts} title="Key concepts" />
            </section>
            <section aria-label="Important syntax">
              <h2 className="mb-2 font-display text-[22px] font-semibold">Important syntax</h2>
              <Md source={d.revision.syntax} title="Important syntax" />
            </section>
            <section aria-label="Common mistakes">
              <h2 className="mb-2 font-display text-[22px] font-semibold">Common mistakes</h2>
              <Md source={d.revision.mistakes} title="Common mistakes" />
            </section>
            <section aria-label="Recall questions">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-[22px] font-semibold">Recall questions</h2>
                <button type="button" className={btn} onClick={() => setShown(shown.size === questions.length ? new Set() : new Set(questions.keys()))}>
                  {shown.size === questions.length ? "Hide all" : "Show all"}
                </button>
              </div>
              <ol className="space-y-3">
                {questions.map((x, i) => (
                  <Answer key={i} n={i + 1} q={x.q} a={x.a} open={shown.has(i)} onToggle={() => setShown((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
                ))}
              </ol>
            </section>
          </>
        ) : (
          <p role="note" className="rounded-arc-card border border-dashed border-arc-border-strong bg-arc-surface p-4 text-sm text-arc-text-muted">
            Revision content is not available for this lesson yet. Open the full lesson to review it.
          </p>
        )}
        <nav aria-label="Related" className="flex flex-col gap-2 tablet:flex-row tablet:flex-wrap">
          <Link to={`/learning/${d.links.lesson.skillId}/${d.links.lesson.topicId}`} className={btn}>
            Open the full lesson
          </Link>
          {d.links.exercises > 0 && (
            <Link to={`/practice?topic=${encodeURIComponent(d.topic.id)}`} className={btn}>
              Exercises for this topic ({d.links.exercises})
            </Link>
          )}
          {d.links.assessments > 0 && (
            <Link to={`/assessments?topic=${encodeURIComponent(d.topic.id)}`} className={btn}>
              Assessments for this topic ({d.links.assessments})
            </Link>
          )}
        </nav>
      </div>

      <div role="region" aria-label="Revision actions" className="sticky z-10 mt-6 border-t border-arc-border bg-arc-bar px-4 py-2 tablet:px-5 tablet:py-3 desktop:px-6" style={{ ...stickyBottom(bp), paddingBottom: focus && mobile ? "max(8px, env(safe-area-inset-bottom))" : undefined }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 basis-40 text-sm">{status}</p>
          {open && (
            <div className={`flex gap-2 ${mobile ? "w-full" : ""}`}>
              <button type="button" className={`${btn} ${mobile ? "flex-1" : ""}`} onClick={() => setMove(true)} disabled={busy}>
                Reschedule
              </button>
              <button type="button" className={`${btnPrimary} ${mobile ? "flex-1" : ""}`} onClick={() => void complete()} disabled={busy}>
                Mark revision completed
              </button>
            </div>
          )}
        </div>
        {note && (
          <p role="alert" className="mt-1 text-sm text-arc-text-muted">
            {note}
          </p>
        )}
      </div>
      {move && (
        <DateDialog title="Reschedule revision" today={d.today} busy={busy} error={moveErr} onSave={(x) => void reschedule(x)} onCancel={() => { setMove(false); setMoveErr(null); }}>
          <span className="block">Due {formatDay(d.dueDate)}{d.originalDueDate !== d.dueDate && ` · Originally due ${formatDay(d.originalDueDate)}`}</span>
        </DateDialog>
      )}
    </>
  );
}

export default function RevisionSession() {
  const { revisionId = "" } = useParams();
  const state = useFetch(() => getRevision(revisionId), revisionId, { refreshOnVisible: true });
  const [local, setLocal] = useState<RevisionDetail | null>(null);
  const data = state.status === "ready" ? state.data : null;
  if (state.status === "loading") return <LoadingNote what="revision" />;
  if (state.status === "error") {
    if (state.httpStatus === 404)
      return (
        <section className="rounded-arc-card border border-dashed border-arc-border-strong bg-arc-surface p-6" aria-label="Not available">
          <h1 className="font-display text-xl font-semibold">This revision is not available.</h1>
          <Link to="/revision" className={`${btnPrimary} mt-4`}>
            Back to Revision
          </Link>
        </section>
      );
    return (
      <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
        <h1 className="text-base font-medium">Could not load this revision</h1>
        <p className="mt-2 text-sm text-arc-text-muted">Check your connection and try again.</p>
        <div className="mt-3">
          <InlineRetry onClick={state.retry} />
        </div>
      </section>
    );
  }
  return <Session key={`${revisionId}:${data?.dueDate}:${data?.state}`} d={local && local.id === revisionId ? local : (data as RevisionDetail)} reload={(next) => (next ? setLocal(next) : (setLocal(null), state.refresh()))} />;
}
