import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { InlineRetry, ProgressBar, Tag, btn, btnPrimary } from "../components/practice/bits";
import { ReminderBanner } from "../components/schedule/ReminderBanner";
import { Icon } from "../components/shell/Icon";
import { useFetch } from "../hooks/useFetch";
import { formatDay } from "../lib/format";
import { getDashboard, targetDate, targetText, type Dashboard as Data, type DashboardRow } from "../lib/dashboard";
import { lateText, plural } from "../lib/schedule";
import { LoadingNote } from "./Curriculum";

const card = "rounded-arc-card border border-arc-border bg-arc-surface p-5 max-[767px]:p-4";
const label = "text-[11px] font-semibold tracking-[0.12em] text-arc-text-muted uppercase";
const KIND_ICON = { revision: "revision", lesson: "learning", exercise: "practice", assessment: "assessments" } as const;
const KIND_WORD = { lesson: "Lesson", exercise: "Exercise", assessment: "Assessment" } as const;

function Card({ title, aria, children, action }: { title: string; aria?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section aria-label={aria ?? title} className={card}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function SkillCard({ d }: { d: Data }) {
  const s = d.activeSkill;
  if (!s)
    return (
      <section aria-label="Current skill" className={card}>
        <p className={label}>Current skill</p>
        <h2 className="mt-2 font-display text-xl font-semibold">{d.hasCompletedSkill ? "Choose your next skill" : "Choose your first skill"}</h2>
        <p className="mt-2 text-sm text-arc-text-muted">Only one skill is active at a time. You can read any published lesson without activating one.</p>
        <Link to="/curriculum" className={`${btnPrimary} mt-4 max-[767px]:w-full`}>
          Open Curriculum
        </Link>
      </section>
    );
  return (
    <section aria-label="Current skill" className={card}>
      <p className={label}>Current skill</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="font-display text-xl font-semibold">{s.title}</h2>
        <Tag icon="active">Active</Tag>
        <span className="text-xs text-arc-text-muted">{s.dual ? "Job Readiness" : "Full syllabus"}</span>
      </div>
      <div className="mt-4 flex items-baseline gap-3">
        <span className="font-display text-xl font-bold">{s.percent}%</span>
        <span className="text-sm text-arc-text-muted">
          {s.done} of {s.total} required {s.dual ? "Job Readiness " : ""}items
        </span>
      </div>
      <div className="mt-2">
        <ProgressBar value={s.percent} label={s.dual ? "Job Readiness progress" : "Skill progress"} />
      </div>
      {s.full && (
        <>
          <p className="mt-3 text-xs text-arc-text-muted">
            Full syllabus: {s.full.percent}% · {s.full.done} of {s.full.total} required items
          </p>
          <div className="mt-1.5">
            <ProgressBar value={s.full.percent} label="Full syllabus progress" />
          </div>
        </>
      )}
      {s.next ? (
        <>
          <p className="mt-4 text-sm">
            <span className="text-arc-text-muted">Next: </span>
            {s.next.title}
            {s.next.stage ? <span className="text-arc-text-muted"> ({s.next.stage})</span> : null}
          </p>
          <Link to={s.next.link} className={`${btnPrimary} mt-3 max-[767px]:w-full`}>
            Continue learning
          </Link>
        </>
      ) : (
        <p className="mt-4 text-sm text-arc-text-muted">Nothing left to plan for this skill right now.</p>
      )}
    </section>
  );
}

function TodayRow({ r }: { r: DashboardRow }) {
  return (
    <li className="flex items-start gap-3 border-t border-arc-border py-3 first:border-t-0">
      <Icon name={KIND_ICON[r.kind]} size={18} className="mt-0.5 flex-none text-arc-text-nav" />
      <div className="min-w-0 flex-1">
        <Link to={r.link} className="font-display text-[14.5px] font-semibold break-words hover:underline">
          {r.title}
        </Link>
        <p className="mt-0.5 text-xs text-arc-text-muted">{r.meta}</p>
      </div>
      {r.state === "overdue" ? (
        <span className="inline-flex flex-none items-center gap-1 text-xs font-semibold text-arc-danger">
          <Icon name="alert" size={13} /> Overdue · {lateText(r.daysLate)}
        </span>
      ) : r.state === "due" ? (
        <span className="flex-none text-xs font-semibold">Due today</span>
      ) : null}
    </li>
  );
}

export default function Dashboard() {
  const state = useFetch(getDashboard, "dashboard", { refreshOnVisible: true });
  const d = state.status === "ready" ? state.data : null;
  const overdueOrDue = d ? d.revisions.overdue + d.revisions.dueToday : 0;
  const caughtUp = !!d && !!d.activeSkill && overdueOrDue === 0 && d.todayPlan.count === 0;

  return (
    <>
      <PageHeader title="Dashboard" subtitle="What to do now." />
      {state.status === "loading" && <LoadingNote what="dashboard" />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">Could not load your dashboard</h2>
          <p className="mt-2 text-sm text-arc-text-muted">{state.message} Check your connection and try again.</p>
          <div className="mt-3">
            <InlineRetry onClick={state.retry} />
          </div>
        </section>
      )}
      {d && (
        <>
          <ReminderBanner summary={{ today: d.today, overdue: d.revisions.overdue, due: d.revisions.dueToday, oldest: d.revisions.oldest, nextDueDate: d.revisions.nextDueDate }} />
          <div className="grid gap-4 desktop:grid-cols-[1.1fr_1fr]">
            <div className="grid content-start gap-4">
              <SkillCard d={d} />
              <Card title="Today" action={<Link to="/schedule" className="text-sm underline">View schedule</Link>}>
                {d.todayPlan.count === 0 ? (
                  <p className="inline-flex items-center gap-2 text-sm text-arc-text-muted">
                    {caughtUp && <Icon name="check" size={16} />}
                    {caughtUp ? "All caught up. No tasks today and no revisions due." : "Nothing planned for today"}
                  </p>
                ) : (
                  <>
                    <ul>{d.todayPlan.items.map((r) => <TodayRow key={r.key} r={r} />)}</ul>
                    {d.todayPlan.count > d.todayPlan.items.length && <p className="mt-2 text-xs text-arc-text-muted">{d.todayPlan.items.length} of {d.todayPlan.count} tasks</p>}
                  </>
                )}
              </Card>
            </div>
            <div className="grid content-start gap-4">
              <Card title="Revisions" action={<Link to="/revision" className="text-sm underline">Open Revision</Link>}>
                <dl className="grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-arc-text-muted">Overdue</dt>
                    <dd className={`font-display text-xl font-bold ${d.revisions.overdue > 0 ? "text-arc-danger" : ""}`}>{d.revisions.overdue}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-arc-text-muted">Due today</dt>
                    <dd className="font-display text-xl font-bold">{d.revisions.dueToday}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-arc-text-muted">Next due date</dt>
                    <dd className="font-display text-xl font-bold">{d.revisions.nextDueDate ? formatDay(d.revisions.nextDueDate) : "None"}</dd>
                  </div>
                </dl>
              </Card>
              <Card title="Overall curriculum progress">
                <p className="text-sm">
                  {d.overall.skillsCompleted} of {d.overall.skillsTotal} skills completed
                </p>
                <p className="mt-1 text-sm text-arc-text-muted">
                  {d.overall.itemsDone} of {d.overall.itemsTotal} required items done
                </p>
                <div className="mt-2">
                  <ProgressBar value={d.overall.itemsTotal ? Math.floor((100 * d.overall.itemsDone) / d.overall.itemsTotal) : 0} label="Overall required items done" />
                </div>
              </Card>
              {d.contentUpdates.count > 0 && (
                <Card title={`Content updates (${d.contentUpdates.count})`} aria="Content updates">
                  <ul>
                    {d.contentUpdates.items.map((u) => (
                      <li key={`${u.kind}:${u.link}:${u.title}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-arc-border py-3 first:border-t-0">
                        <div className="min-w-0 flex-1 basis-40">
                          <p className="font-display text-[14.5px] font-semibold break-words">{u.title}</p>
                          <p className="mt-0.5 text-xs text-arc-text-muted">
                            {u.skill.title} · {KIND_WORD[u.kind]}
                          </p>
                        </div>
                        {u.reopened ? <Tag dashed icon="reopen">Reopened</Tag> : <Tag dashed icon="plus">New</Tag>}
                        <Link to={u.link} className={btn} aria-label={`Open ${u.title}`}>
                          Open
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {d.contentUpdates.count > d.contentUpdates.items.length && (
                    <p className="mt-2 text-xs text-arc-text-muted">
                      {plural(d.contentUpdates.count - d.contentUpdates.items.length, "more update")}. <Link to="/schedule" className="underline">View schedule</Link>
                    </p>
                  )}
                </Card>
              )}
            </div>
          </div>
          <section aria-label="Employment target countdown" className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-arc-card border border-arc-border bg-arc-surface px-5 py-3.5">
            <h2 className={label}>Employment target</h2>
            <p className="font-mono text-sm font-bold">{targetDate(d.target)}</p>
            <p className="text-sm text-arc-text-muted">· {targetText(d.target)}</p>
          </section>
        </>
      )}
    </>
  );
}
