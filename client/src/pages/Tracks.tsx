import { Link, useParams } from "react-router-dom";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { InlineRetry, StatusGlyph, Tag, btn } from "../components/practice/bits";
import { PracticeTabs } from "../components/practice/PracticeTabs";
import { Icon } from "../components/shell/Icon";
import { useFetch } from "../hooks/useFetch";
import { getTrackList, OWNERSHIP_LABEL, type Kind } from "../lib/tracks";
import { LoadingNote } from "./Curriculum";

const COPY: Record<Kind, { title: string; subtitle: string; empty: string }> = {
  experience: { title: "Experience and projects", subtitle: "Factual learning about your projects and work, then written answers evaluated against a hidden reference. Never a script to memorise.", empty: "No experience learning is published yet." },
  communication: { title: "Behavioural and communication", subtitle: "Self-introduction, HR and situational questions, and professional English. Text only: type your answers.", empty: "No communication learning is published yet." },
};

export default function Tracks() {
  const { kind: raw } = useParams();
  const kind: Kind = raw === "communication" ? "communication" : "experience";
  const state = useFetch(() => getTrackList(kind), `tracks:${kind}`, { refreshOnVisible: true });
  const copy = COPY[kind];
  return (
    <>
      <PageHeader title="Practice" docTitle={kind === "communication" ? "Communication" : "Experience"} subtitle={copy.subtitle} />
      <PracticeTabs />
      {state.status === "loading" && <LoadingNote what={copy.title.toLowerCase()} />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">Could not load this section</h2>
          <p className="mt-2 text-sm text-arc-text-muted">{state.message} Check your connection and try again.</p>
          <div className="mt-3"><InlineRetry onClick={state.retry} /></div>
        </section>
      )}
      {state.status === "ready" && (
        <>
          {!state.data.aiAvailable && <p role="status" className="mb-4 text-sm text-arc-text-muted">The AI evaluator is not available right now. You can study and write answers; evaluation needs the AI.</p>}
          {state.data.tracks.length === 0 && <EmptyState title="Nothing published yet">{copy.empty}</EmptyState>}
          {state.data.tracks.map((t) => (
            <section key={t.id} aria-label={t.title} className="mb-8">
              <h2 className="font-display text-xl font-semibold">{t.title} {t.fixture && <Tag dashed>Fixture</Tag>}</h2>
              {t.summary && <p className="mt-1 text-sm text-arc-text-muted">{t.summary}</p>}
              <h3 className="mt-4 mb-2 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">Learning</h3>
              <ul className="overflow-hidden rounded-arc-card border border-arc-border bg-arc-surface">
                {t.units.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-arc-border px-4 py-3 first:border-t-0">
                    <StatusGlyph status={u.completed ? "completed" : "not_started"} size={18} />
                    <div className="min-w-0 flex-1 basis-56">
                      <p className="font-display text-[14.5px] font-semibold break-words">{u.title}</p>
                      <p className="mt-0.5 text-xs text-arc-text-muted">{u.completed ? "Studied" : "Not studied"}{kind === "experience" ? ` · ${OWNERSHIP_LABEL[u.ownership]}` : ""}</p>
                    </div>
                    <Link to={`/practice/tracks/${kind}/learn/${u.id}`} className={btn} aria-label={`${u.completed ? "Review" : "Study"} ${u.title}`}>{u.completed ? "Review" : "Study"}</Link>
                  </li>
                ))}
              </ul>
              <h3 className="mt-5 mb-2 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">Questions</h3>
              {t.questions.length === 0 ? <p className="text-sm text-arc-text-muted">No questions published yet.</p> : (
                <ul className="overflow-hidden rounded-arc-card border border-arc-border bg-arc-surface">
                  {t.questions.map((q) => (
                    <li key={q.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-arc-border px-4 py-3 first:border-t-0">
                      <Icon name={q.unlocked ? "practice" : "lock"} size={18} className="text-arc-text-nav" />
                      <div className="min-w-0 flex-1 basis-56">
                        <p className="font-display text-[14.5px] font-semibold break-words">{q.title}</p>
                        <p className="mt-0.5 text-xs text-arc-text-muted">
                          {q.unlocked ? "Unlocked" : "Study the linked learning first"}{q.attempts > 0 ? ` · ${q.attempts} ${q.attempts === 1 ? "answer" : "answers"}, last score ${q.lastScore ?? "n/a"}` : ""}
                        </p>
                      </div>
                      <Link to={`/practice/tracks/${kind}/q/${q.id}`} className={btn} aria-label={`Open question ${q.title}`}>{q.attempts > 0 ? "Open" : q.unlocked ? "Answer" : "View"}</Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}
    </>
  );
}
