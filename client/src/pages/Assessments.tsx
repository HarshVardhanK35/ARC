import { useId, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { Icon } from "../components/shell/Icon";
import { InlineRetry, MilestoneTag, SelectBox, StatusGlyph, Tag, btn, btnPrimary, selectClass } from "../components/practice/bits";
import { useFetch } from "../hooks/useFetch";
import { errorMessage } from "../lib/api";
import { formatDateIst } from "../lib/format";
import { completeAssessment, failureCode, listAssessments, undoAssessment, type ExternalAssessment } from "../lib/progress";
import { LoadingNote } from "./Curriculum";

const field = "min-h-11 w-full rounded-arc-control border border-arc-border-strong bg-arc-surface pl-3 text-sm text-arc-text desktop:min-h-10";

function Row({ a, onChanged }: { a: ExternalAssessment; onChanged: () => void }) {
  const why = useId(); // unique per row: the disabled completion button points at its own explanation
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const completed = a.state === "completed";

  const run = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setNote(failureCode(e) === "skill_not_active" ? "Updated on another device. Refreshed." : `Could not ${what}. ${errorMessage(e)}`);
    } finally {
      setBusy(false);
      setConfirm(false);
      onChanged();
    }
  };

  return (
    <li className="rounded-arc-card border border-arc-border bg-arc-surface px-4 py-3.5">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
          <StatusGlyph status={completed ? "completed" : "not_started"} size={20} />
          <div className="min-w-0">
            <h3 className="break-words font-display text-[15px] font-semibold">{a.title}</h3>
            <p className="mt-0.5 text-xs text-arc-text-muted">
              {a.provider} · {a.scope === "skill" ? "Skill assessment" : a.topics.map((t) => t.title).join(", ")}
            </p>
            <p className="mt-1.5 flex flex-wrap items-center gap-2">
              <Tag dashed={!a.required}>{a.required ? "Required" : "Optional"}</Tag>
              <MilestoneTag milestone={a.milestone} />
              {a.reopened && (
                <Tag dashed icon="reopen">
                  Reopened
                </Tag>
              )}
              {a.pendingUpdate && (
                <Tag dashed icon="plus">
                  New in the latest content
                </Tag>
              )}
              {completed && <span className="text-xs text-arc-text-muted">Completed {formatDateIst(a.completedAt)}</span>}
            </p>
          </div>
        </div>
        <div className="flex w-full flex-col gap-2 tablet:w-auto tablet:flex-row tablet:flex-wrap tablet:items-center">
          <a href={a.url} target="_blank" rel="noopener noreferrer" className={`${btn} w-full tablet:w-auto`} aria-label={`Open assessment: ${a.title} (${a.host}, opens in a new tab)`}>
            <Icon name="ext" size={15} /> Open assessment <span className="text-xs font-normal text-arc-text-muted">{a.host}</span>
          </a>
          {completed ? (
            a.canUndo && (
              <button type="button" className={`${btn} w-full tablet:w-auto`} disabled={busy} onClick={() => setConfirm(true)}>
                Mark as not completed
              </button>
            )
          ) : (
            <button type="button" className={`${btnPrimary} w-full tablet:w-auto`} disabled={!a.canComplete || busy} aria-describedby={a.canComplete ? undefined : why} onClick={() => void run("record completion", () => completeAssessment(a.id))}>
              I completed this
            </button>
          )}
        </div>
      </div>
      {!completed && !a.canComplete && (
        <p id={why} className="mt-2 flex items-start gap-1.5 text-[13px] text-arc-text-muted">
          <Icon name="lock" size={13} className="mt-0.5" /> Activate {a.skill.title} to record completion
        </p>
      )}
      {note && (
        <p role="alert" className="mt-2 text-sm text-arc-text-muted">
          {note}
        </p>
      )}
      {confirm && (
        <ConfirmDialog title="Mark as not completed?" confirmLabel="Mark as not completed" busy={busy} onCancel={() => setConfirm(false)} onConfirm={() => void run("undo completion", () => undoAssessment(a.id))}>
          Mark this assessment as not completed? Your progress and plan are updated. ARC keeps the completion history.
        </ConfirmDialog>
      )}
    </li>
  );
}

export default function Assessments() {
  const [params, setParams] = useSearchParams();
  const f = { skill: params.get("skill") ?? "", topic: params.get("topic") ?? "", status: params.get("status") ?? "" };
  const state = useFetch(() => listAssessments({}), "assessments", { refreshOnVisible: true });
  const all = state.status === "ready" ? state.data : [];
  const set = (next: Partial<typeof f>) => {
    const merged = { ...f, ...next };
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    setParams(q);
  };
  const skills = useMemo(() => [...new Map(all.map((a) => [a.skill.id, a.skill])).values()].sort((x, y) => x.order - y.order), [all]);
  const topics = useMemo(() => [...new Map(all.filter((a) => !f.skill || a.skill.id === f.skill).flatMap((a) => a.topics).map((t) => [t.id, t])).values()], [all, f.skill]);
  const shown = all.filter((a) => (!f.skill || a.skill.id === f.skill) && (!f.topic || a.topics.some((t) => t.id === f.topic)) && (!f.status || a.state === f.status));
  const active = !!(f.skill || f.topic || f.status);

  const sel = (label: string, key: "skill" | "topic" | "status", any: string, options: { id: string; label: string }[]) => (
    <label className="block min-w-0 text-xs text-arc-text-muted">
      {label}
      <SelectBox className="mt-1">
        <select className={`${field} ${selectClass} min-w-0 max-w-full truncate`} value={f[key]} onChange={(e) => set({ [key]: e.target.value, ...(key === "skill" ? { topic: "" } : {}) })}>
          <option value="">{any}</option>
          {f[key] && !options.some((o) => o.id === f[key]) && <option value={f[key]}>{f[key]}</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </SelectBox>
    </label>
  );

  // Group by skill; inside a skill the list is already ordered topic assessments first, then skill-level ones ("Skill assessments").
  const groups = shown.reduce<{ skill: ExternalAssessment["skill"]; topic: ExternalAssessment[]; skillLevel: ExternalAssessment[] }[]>((acc, a) => {
    let g = acc.find((x) => x.skill.id === a.skill.id);
    if (!g) acc.push((g = { skill: a.skill, topic: [], skillLevel: [] }));
    (a.scope === "skill" ? g.skillLevel : g.topic).push(a);
    return acc;
  }, []);

  return (
    <>
      <PageHeader title="Assessments" subtitle="Take these on the provider's site, then confirm here. ARC does not run, grade or verify them." />
      {state.status === "loading" && <LoadingNote what="assessments" />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">Could not load assessments</h2>
          <p className="mt-2 text-sm text-arc-text-muted">{state.message} Your filters are kept.</p>
          <div className="mt-3">
            <InlineRetry onClick={state.retry} />
          </div>
        </section>
      )}
      {state.status === "ready" &&
        (all.length === 0 ? (
          <EmptyState title="No assessments published yet">Assessments appear here after they have been curated, verified and published.</EmptyState>
        ) : (
          <div className="space-y-5">
            <form role="search" aria-label="Filter assessments" onSubmit={(e) => e.preventDefault()} className="grid grid-cols-1 gap-3 tablet:grid-cols-3 desktop:grid-cols-[repeat(3,220px)_auto] desktop:items-end">
              {sel("Skill", "skill", "All skills", skills.map((k) => ({ id: k.id, label: k.title })))}
              {sel("Topic", "topic", "All topics", topics.map((t) => ({ id: t.id, label: t.title })))}
              {sel("Status", "status", "Any status", [{ id: "not_started", label: "Not started" }, { id: "completed", label: "Completed" }])}
              <button type="button" className={btn} disabled={!active} onClick={() => setParams(new URLSearchParams())}>
                Clear filters
              </button>
            </form>
            {shown.length === 0 ? (
              <EmptyState title="No assessments match these filters">
                <button type="button" className={btn} onClick={() => setParams(new URLSearchParams())}>
                  Clear filters
                </button>
              </EmptyState>
            ) : (
              groups.map((g) => (
                <section key={g.skill.id} aria-label={g.skill.title} className="space-y-3">
                  <h2 className="font-display text-lg font-semibold">{g.skill.title}</h2>
                  {g.topic.length > 0 && (
                    <ul className="space-y-2.5">
                      {g.topic.map((a) => (
                        <Row key={a.id} a={a} onChanged={state.refresh} />
                      ))}
                    </ul>
                  )}
                  {g.skillLevel.length > 0 && (
                    <>
                      <h3 className="pt-1 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">Skill assessments</h3>
                      <ul className="space-y-2.5">
                        {g.skillLevel.map((a) => (
                          <Row key={a.id} a={a} onChanged={state.refresh} />
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              ))
            )}
          </div>
        ))}
    </>
  );
}
