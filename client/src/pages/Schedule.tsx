import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Disclosure } from "../components/Disclosure";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { DateDialog } from "../components/schedule/DateDialog";
import { ReminderBanner } from "../components/schedule/ReminderBanner";
import { Icon } from "../components/shell/Icon";
import { InlineRetry, StatusGlyph, Tag, btn } from "../components/practice/bits";
import { useBreakpoint } from "../hooks/useBreakpoint";
import { useFetch } from "../hooks/useFetch";
import { useRevisionSummary } from "../hooks/useRevisionSummary";
import { errorMessage } from "../lib/api";
import { formatDay } from "../lib/format";
import { getPlan, lateText, moveTask, rescheduleRevision, resetTask, type Plan, type PlanTask, type RevisionItem } from "../lib/schedule";
import { LoadingNote } from "./Curriculum";

const panel = "overflow-hidden rounded-arc-card border border-arc-border bg-arc-surface";
type Moving = { kind: "task"; task: PlanTask } | { kind: "revision"; rev: RevisionItem };
const KIND_ICON = { lesson: "learning", exercise: "practice", assessment: "assessments" } as const;

function Row({ icon, title, meta, tags, to, onMove, extra, moveLabel }: { icon: Parameters<typeof Icon>[0]["name"]; title: string; meta: string; tags?: ReactNode; to: string; onMove?: () => void; extra?: ReactNode; moveLabel?: string }) {
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2.5 border-t border-arc-border px-4 py-3 first:border-t-0">
      <Icon name={icon} size={18} className="mt-0.5 text-arc-text-nav" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="break-words font-display text-[14.5px] font-semibold">{title}</p>
        <p className="mt-0.5 text-xs text-arc-text-muted">{meta}</p>
        {tags && <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">{tags}</p>}
      </div>
      <div className="flex w-full gap-2 tablet:w-auto">
        <Link to={to} className={`${btn} flex-1 tablet:flex-none`} aria-label={`Open ${title}`}>
          Open
        </Link>
        {onMove && (
          <button type="button" className={`${btn} flex-1 tablet:flex-none`} onClick={onMove} aria-label={`${moveLabel ?? "Move"} ${title}`}>
            {moveLabel ?? "Move"}
          </button>
        )}
        {extra}
      </div>
    </li>
  );
}

export default function Schedule() {
  const bp = useBreakpoint();
  const { summary, refresh } = useRevisionSummary();
  const state = useFetch(getPlan, "plan", { refreshOnVisible: true });
  const [moving, setMoving] = useState<Moving | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const plan: Plan | null = state.status === "ready" ? state.data : null;

  const done = () => {
    state.refresh();
    refresh();
  };
  const save = async (date: string) => {
    if (!moving) return;
    setBusy(true);
    setErr(null);
    try {
      if (moving.kind === "task") await moveTask(moving.task.key, date);
      else await rescheduleRevision(moving.rev.id, date);
      setMoving(null);
      done();
    } catch (e) {
      setErr(`${moving.kind === "task" ? "Could not move the task. It stays where it is." : "Could not save. The revision is still open."} ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const reset = async (t: PlanTask) => {
    setNote(null);
    try {
      await resetTask(t.key);
      done();
    } catch (e) {
      setNote(`Could not reset the task. ${errorMessage(e)}`);
    }
  };

  const revRow = (r: RevisionItem) => (
    <Row
      key={r.id}
      icon="revision"
      title={r.topic.title}
      meta={`${r.skill.title} · Revision ${r.cycle} of 6 · ${r.state === "overdue" ? `Due ${formatDay(r.dueDate)}` : "Due today"} · ${r.minutes} min`}
      tags={
        <>
          {r.state === "overdue" ? <span className="inline-flex items-center gap-1 font-semibold text-arc-danger"><Icon name="alert" size={13} /> Overdue · {lateText(r.daysLate)}</span> : <span className="font-semibold">Due today</span>}
          {r.rescheduled && <Tag dashed icon="moved">Rescheduled</Tag>}
        </>
      }
      to={`/revision/${r.id}`}
      onMove={() => setMoving({ kind: "revision", rev: r })}
    />
  );
  const taskRow = (t: PlanTask, opts?: { today?: boolean; later?: boolean }) => (
    <Row
      key={t.key}
      icon={KIND_ICON[t.kind]}
      title={t.title}
      meta={[t.skill.title, t.topic && t.kind !== "lesson" ? t.topic.title : null, t.minutes ? `${t.minutes} min` : t.kind === "assessment" ? "Assessment" : null].filter(Boolean).join(" · ")}
      tags={
        <>
          <span className="inline-flex items-center gap-1.5"><StatusGlyph status={t.state === "in_progress" ? "in_progress" : "not_started"} size={14} /> {t.state === "in_progress" ? "In progress" : "Not started"}</span>
          {t.isNew && <Tag dashed icon="plus">New</Tag>}
          {t.reopened && <Tag dashed icon="reopen">Reopened</Tag>}
          {t.plannedDate && <Tag dashed icon="moved">Planned for {formatDay(t.plannedDate)}{t.originalDate && t.originalDate !== t.plannedDate ? `, originally ${formatDay(t.originalDate)}` : ""}</Tag>}
        </>
      }
      to={t.link}
      moveLabel={opts?.today ? "Move to today" : "Move"}
      onMove={() => (opts?.today ? void (async () => { setMoving(null); try { await moveTask(t.key, plan?.date ?? ""); done(); } catch (e) { setNote(`Could not move the task. It stays where it is. ${errorMessage(e)}`); } })() : setMoving({ kind: "task", task: t }))}
      extra={t.plannedDate ? <button type="button" className={`${btn} flex-1 tablet:flex-none`} onClick={() => void reset(t)}>Reset to default</button> : undefined}
    />
  );

  const section = (title: string, count: number | null, body: ReactNode, open = false) =>
    bp === "mobile" ? (
      <Disclosure key={title} className="mb-3" title={title} meta={count === null ? undefined : String(count)} defaultOpen={open}>
        {body}
      </Disclosure>
    ) : (
      <section key={title} aria-label={title} className="mb-6">
        <h2 className="mb-2 flex items-baseline gap-2 font-display text-lg font-semibold">
          {title} {count !== null && <span className="text-sm font-normal text-arc-text-muted">{count}</span>}
        </h2>
        {body}
      </section>
    );
  const list = (items: ReactNode[]) => <ul className={bp === "mobile" ? "-mx-4 -my-4" : panel}>{items}</ul>;

  return (
    <>
      <PageHeader title="Schedule" subtitle={plan ? `Today, ${formatDay(plan.date)}` : "Your plan for today"} />
      <ReminderBanner summary={summary} hideLink />
      {note && (
        <p role="alert" className="mb-4 text-sm text-arc-text-muted">
          {note}
        </p>
      )}
      {state.status === "loading" && <LoadingNote what="your plan" />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">Could not load the schedule</h2>
          <p className="mt-2 text-sm text-arc-text-muted">{state.message} Check your connection and try again.</p>
          <div className="mt-3">
            <InlineRetry onClick={state.retry} />
          </div>
        </section>
      )}
      {plan && (
        <>
          {!plan.activeSkill && (
            <EmptyState title="No active skill.">
              Activate a skill to plan learning. Revisions still appear here.{" "}
              <Link to="/curriculum" className="underline">
                Open Curriculum
              </Link>
            </EmptyState>
          )}
          {plan.overdueRevisions.length > 0 && section("Overdue revisions", plan.overdueRevisions.length, list(plan.overdueRevisions.map(revRow)), true)}
          {plan.todayRevisions.length > 0 && section("Today's revisions", plan.todayRevisions.length, list(plan.todayRevisions.map(revRow)), true)}
          {plan.activeSkill &&
            (plan.today.tasks.length > 0 ? (
              section("Today's learning", plan.today.tasks.length, (
                <>
                  {plan.today.stage && <p className="mb-2 text-sm text-arc-text-muted">{plan.today.stage}</p>}
                  {list(plan.today.tasks.map((t) => taskRow(t)))}
                </>
              ), true)
            ) : (
              plan.overdueRevisions.length + plan.todayRevisions.length === 0 && <EmptyState title="Nothing planned for today">You are caught up with {plan.activeSkill.title} for now.</EmptyState>
            ))}
          {plan.upNext.length > 0 && (
            <Disclosure className="mb-3" title="Up next" meta="Later topics">
              {plan.upNext.map((g) => (
                <div key={g.stage} className="mb-4 last:mb-0">
                  <h3 className="mb-1.5 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">{g.stage}</h3>
                  <ul className={bp === "mobile" ? "" : panel}>{g.tasks.map((t) => taskRow(t, { today: true }))}</ul>
                </div>
              ))}
            </Disclosure>
          )}
          {plan.contentUpdates.length > 0 && (
            <Disclosure className="mb-3" title="Content updates" meta={`${plan.contentUpdates.reduce((n, g) => n + g.tasks.length, 0)} pending`}>
              {plan.contentUpdates.map((g) => (
                <div key={g.skill.id} className="mb-4 last:mb-0">
                  <h3 className="mb-1.5 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">{g.skill.title}</h3>
                  <ul className={bp === "mobile" ? "" : panel}>{g.tasks.map((t) => taskRow(t))}</ul>
                </div>
              ))}
            </Disclosure>
          )}
          {plan.scheduledLater.length > 0 && (
            <Disclosure className="mb-3" title={`Scheduled later (${plan.scheduledLater.reduce((n, g) => n + g.tasks.length, 0)})`}>
              {plan.scheduledLater.map((g) => (
                <div key={g.date} className="mb-4 last:mb-0">
                  <h3 className="mb-1.5 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">{formatDay(g.date)}</h3>
                  <ul className={bp === "mobile" ? "" : panel}>{g.tasks.map((t) => taskRow(t))}</ul>
                </div>
              ))}
            </Disclosure>
          )}
          {plan.activeSkill && plan.overdueRevisions.length + plan.todayRevisions.length + plan.today.tasks.length === 0 && plan.upNext.length === 0 && <p className="mt-2 inline-flex items-center gap-2 text-sm"><Icon name="check" size={16} /> All caught up</p>}
        </>
      )}
      {moving && plan && (
        <DateDialog title={moving.kind === "task" ? "Move task" : "Reschedule revision"} today={plan.date} busy={busy} error={err} onSave={(d) => void save(d)} onCancel={() => { setMoving(null); setErr(null); }}>
          <span className="block">{moving.kind === "task" ? moving.task.title : `${moving.rev.topic.title} · Revision ${moving.rev.cycle} of 6`}</span>
        </DateDialog>
      )}
    </>
  );
}
