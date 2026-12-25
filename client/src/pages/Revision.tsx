import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Disclosure } from "../components/Disclosure";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { DateDialog } from "../components/schedule/DateDialog";
import { ReminderBanner } from "../components/schedule/ReminderBanner";
import { Icon } from "../components/shell/Icon";
import { InlineRetry, SelectBox, Tag, btn, btnPrimary, selectClass } from "../components/practice/bits";
import { useFetch } from "../hooks/useFetch";
import { useRevisionSummary } from "../hooks/useRevisionSummary";
import { errorMessage } from "../lib/api";
import { formatDateIst, formatDay } from "../lib/format";
import { getRevisions, lateText, rescheduleRevision, type RevisionItem } from "../lib/schedule";
import { LoadingNote } from "./Curriculum";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthOf = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

export function RevisionRow({ r, today, onMove }: { r: RevisionItem; today: string; onMove?: (r: RevisionItem) => void }) {
  const overdue = r.state === "overdue";
  const open = r.state === "overdue" || r.state === "due" || r.state === "upcoming";
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-3 border-t border-arc-border px-4 py-3 first:border-t-0">
      <Icon name={overdue ? "alert" : r.state === "completed" ? "check" : r.state === "suspended" ? "pause" : "revision"} size={18} className={`mt-0.5 ${overdue ? "text-arc-danger" : "text-arc-text-nav"}`} />
      <div className="min-w-0 flex-1 basis-56">
        <p className="break-words font-display text-[14.5px] font-semibold">{r.topic.title}</p>
        <p className="mt-0.5 text-xs text-arc-text-muted">
          {r.skill.title} · Revision {r.cycle} of 6 · Due {formatDay(r.dueDate)}
          {r.rescheduled && r.originalDueDate !== r.dueDate && ` · Originally due ${formatDay(r.originalDueDate)}`}
        </p>
        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
          {overdue && <span className="inline-flex items-center gap-1 font-semibold text-arc-danger"><Icon name="alert" size={13} /> Overdue · {lateText(r.daysLate)}</span>}
          {r.state === "due" && <span className="font-semibold">Due today</span>}
          {r.rescheduled && <Tag dashed icon="moved">Rescheduled</Tag>}
          {r.state === "completed" && <span className="text-arc-text-muted">on {formatDateIst(r.completedAt)}</span>}
        </p>
      </div>
      {open && (
        <div className="flex w-full gap-2 tablet:w-auto">
          <Link to={`/revision/${r.id}`} className={`${btnPrimary} flex-1 tablet:flex-none`}>
            Start revision
          </Link>
          {onMove && (
            <button type="button" className={`${btn} flex-1 tablet:flex-none`} onClick={() => onMove(r)} aria-label={`Reschedule ${r.topic.title}, revision ${r.cycle}`}>
              Reschedule
            </button>
          )}
        </div>
      )}
      {r.state === "suspended" && (
        <Link to={`/revision/${r.id}`} className={btn}>
          View
        </Link>
      )}
    </li>
  );
}

const panel = "overflow-hidden rounded-arc-card border border-arc-border bg-arc-surface";

export default function Revision() {
  const [params, setParams] = useSearchParams();
  const skill = params.get("skill") ?? "";
  const [all, setAll] = useState(false);
  const { summary, refresh } = useRevisionSummary();
  const state = useFetch(() => getRevisions({ all, skill: skill || undefined }), `rev:${all}:${skill}`, { refreshOnVisible: true });
  const [moving, setMoving] = useState<RevisionItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const data = state.status === "ready" ? state.data : null;
  const skills = useMemo(() => [...new Map((data?.items ?? []).map((i) => [i.skill.id, i.skill.title])).entries()], [data]);

  const save = async (date: string) => {
    if (!moving) return;
    setBusy(true);
    setErr(null);
    try {
      await rescheduleRevision(moving.id, date);
      setMoving(null);
      state.refresh();
      refresh();
    } catch (e) {
      setErr(`Could not save. ${errorMessage(e)} The revision is still open.`);
    } finally {
      setBusy(false);
    }
  };

  const pick = (st: RevisionItem["state"]) => (data?.items ?? []).filter((i) => i.state === st);
  const group = (title: string, items: RevisionItem[], extra?: string) =>
    items.length > 0 && (
      <section aria-label={title} className="mb-5">
        <h2 className="mb-2 flex items-baseline gap-2 font-display text-lg font-semibold">
          {title} <span className="text-sm font-normal text-arc-text-muted">{extra ?? items.length}</span>
        </h2>
        <ul className={panel}>
          {items.map((r) => (
            <RevisionRow key={r.id} r={r} today={data?.today ?? ""} onMove={setMoving} />
          ))}
        </ul>
      </section>
    );

  const upcoming = pick("upcoming");
  const hiddenCount = data ? data.counts.upcoming - data.counts.upcomingShown : 0;
  const total = data ? data.counts.overdue + data.counts.due + data.counts.upcoming + data.counts.suspended + data.counts.completed : 0;

  return (
    <>
      <PageHeader title="Revision" subtitle="Short self-recall sessions. A missed revision stays overdue until you complete or reschedule it." />
      <ReminderBanner summary={summary} hideLink />
      {state.status === "loading" && <LoadingNote what="revisions" />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">Could not load revisions</h2>
          <p className="mt-2 text-sm text-arc-text-muted">{state.message} Check your connection and try again.</p>
          <div className="mt-3">
            <InlineRetry onClick={state.retry} />
          </div>
        </section>
      )}
      {data && total === 0 && !skill && <EmptyState title="No revisions yet">No revisions yet. They are scheduled when you complete a lesson.</EmptyState>}
      {data && (total > 0 || skill) && (
        <>
          {skills.length > 0 && (
            <label className="mb-5 block w-full text-xs text-arc-text-muted tablet:max-w-xs">
              Skill
              <SelectBox className="mt-1">
                <select className={`${selectClass} min-h-11 w-full min-w-0 max-w-full truncate rounded-arc-control border border-arc-border-strong bg-arc-surface pl-3 text-sm text-arc-text desktop:min-h-10`} value={skill} onChange={(e) => setParams(e.target.value ? { skill: e.target.value } : {})}>
                  <option value="">All skills</option>
                  {skills.map(([id, title]) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
                </select>
              </SelectBox>
            </label>
          )}
          {data.counts.overdue + data.counts.due === 0 && total > 0 && <p className="mb-5 inline-flex items-center gap-2 text-sm"><Icon name="check" size={16} /> All caught up</p>}
          {group("Overdue", pick("overdue"))}
          {group("Due today", pick("due"))}
          {data.counts.upcoming > 0 && (
            <section aria-label="Upcoming" className="mb-5">
              <h2 className="mb-2 flex flex-wrap items-baseline gap-2 font-display text-lg font-semibold">
                Upcoming <span className="text-sm font-normal text-arc-text-muted">{all ? `All · ${data.counts.upcoming}` : `Next ${data.windowDays} days · ${data.counts.upcomingShown}`}</span>
              </h2>
              {all ? (
                [...new Set(upcoming.map((i) => monthOf(i.dueDate)))].map((m) => (
                  <div key={m} className="mb-3">
                    <h3 className="mb-1.5 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">{m}</h3>
                    <ul className={panel}>
                      {upcoming.filter((i) => monthOf(i.dueDate) === m).map((r) => (
                        <RevisionRow key={r.id} r={r} today={data.today} onMove={setMoving} />
                      ))}
                    </ul>
                  </div>
                ))
              ) : (
                <ul className={panel}>
                  {upcoming.map((r) => (
                    <RevisionRow key={r.id} r={r} today={data.today} onMove={setMoving} />
                  ))}
                </ul>
              )}
              {(hiddenCount > 0 || all) && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-arc-text-muted">
                  <button type="button" className={btn} onClick={() => setAll((v) => !v)}>
                    {all ? "Show fewer" : `Show all upcoming (${data.counts.upcoming})`}
                  </button>
                  {!all && hiddenCount > 0 && <span>{hiddenCount} more after {formatDay(upcoming.at(-1)?.dueDate)}</span>}
                </div>
              )}
            </section>
          )}
          {data.counts.suspended > 0 && (
            <Disclosure className="mb-3" title="Suspended" meta={`${data.counts.suspended} · Lesson marked as not completed`}>
              <ul className="-mx-4 -my-4">
                {pick("suspended").map((r) => (
                  <RevisionRow key={r.id} r={r} today={data.today} />
                ))}
              </ul>
            </Disclosure>
          )}
          {data.counts.completed > 0 && (
            <Disclosure className="mb-3" title="Completed" meta={String(data.counts.completed)}>
              <ul className="-mx-4 -my-4">
                {pick("completed").map((r) => (
                  <RevisionRow key={r.id} r={r} today={data.today} />
                ))}
              </ul>
            </Disclosure>
          )}
        </>
      )}
      {moving && data && (
        <DateDialog title="Reschedule revision" today={data.today} busy={busy} error={err} onSave={(d) => void save(d)} onCancel={() => { setMoving(null); setErr(null); }}>
          <span className="block">
            {moving.topic.title} · Revision {moving.cycle} of 6
          </span>
          <span className="block">
            Due {formatDay(moving.dueDate)}
            {moving.originalDueDate !== moving.dueDate && ` · Originally due ${formatDay(moving.originalDueDate)}`}
          </span>
        </DateDialog>
      )}
    </>
  );
}
