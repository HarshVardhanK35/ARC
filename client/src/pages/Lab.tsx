import { Link, useSearchParams } from "react-router-dom";
import { EmptyState, PageHeader } from "../components/PageHeader";
import { InlineRetry, ProgressBar, SelectBox, StatusGlyph, Tag, btn, btnPrimary, selectClass } from "../components/practice/bits";
import { useFetch } from "../hooks/useFetch";
import { CATEGORY_LABEL, getLabList, type Category, type LabListItem } from "../lib/lab";
import { LoadingNote } from "./Curriculum";

const field = "min-h-11 w-full rounded-arc-control border border-arc-border-strong bg-arc-surface pl-3 text-sm text-arc-text desktop:min-h-10";
const CATS: Category[] = ["castwise", "company-1", "general"];
const STATUS_LABEL = { not_started: "Not started", in_progress: "In progress", completed: "Completed" } as const;

function Row({ i }: { i: LabListItem }) {
  // Compact rows. Below 768 px the left and right groups of each line sit at opposite ends; from 768 px each line reads left to right and the
  // Open button sits at the right, vertically centred. Groups wrap naturally when the width runs out.
  const progress = [`Checks ${i.checksDone}/5`, `Hints ${i.hintsUnlocked}/3`, i.retryCount ? `Practised again ${i.retryCount}×` : null].filter(Boolean).join(" · ");
  const hasTags = i.recommended || i.warningCount > 0 || i.fixture;
  return (
    <li className="flex flex-col gap-2.5 border-t border-arc-border px-4 py-2.5 first:border-t-0 tablet:flex-row tablet:items-center tablet:gap-4">
      <div className="min-w-0 flex-1">
        <p data-row="title" className="font-display text-[14.5px] font-semibold break-words">{i.title}</p>
        <div data-row="primary" className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs tablet:justify-start tablet:gap-x-4">
          <span data-meta="size" className="min-w-0 text-arc-text-muted capitalize">{i.difficulty} · {i.estimatedMinutes} min</span>
          <span data-meta="status" className="inline-flex min-w-0 items-center gap-1.5 text-arc-text-nav">
            <StatusGlyph status={i.status} size={14} />
            <span className="min-w-0 break-words">{STATUS_LABEL[i.status]}{i.completedBefore && i.status !== "completed" ? " · Completed before" : ""}</span>
          </span>
        </div>
        <div data-row="secondary" className="mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs tablet:justify-start tablet:gap-x-4">
          <span data-meta="progress" className="min-w-0 text-arc-text-muted">{progress}</span>
          {hasTags && (
            <span data-meta="tags" className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 tablet:justify-start">
              {i.recommended && <Tag icon="active">Recommended next</Tag>}
              {i.warningCount > 0 && <Tag dashed icon="alert">{i.warningCount} {i.warningCount === 1 ? "warning" : "warnings"}</Tag>}
              {i.fixture && <Tag dashed>Fixture</Tag>}
            </span>
          )}
        </div>
      </div>
      <Link to={`/lab/${i.id}`} className={`${i.recommended ? btnPrimary : btn} w-full tablet:w-auto tablet:flex-none`} aria-label={`Open ${i.title}`}>Open</Link>
    </li>
  );
}

export default function Lab() {
  const [params, setParams] = useSearchParams();
  const f = { category: params.get("category") ?? "", skill: params.get("skill") ?? "", status: params.get("status") ?? "" };
  const state = useFetch(() => getLabList(f), `lab:${f.category}|${f.skill}|${f.status}`, { refreshOnVisible: true });
  const set = (next: Partial<typeof f>) => {
    const merged = { ...f, ...next };
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    setParams(q);
  };
  const active = !!(f.category || f.skill || f.status);
  const d = state.status === "ready" ? state.data : null;
  const sel = (label: string, key: keyof typeof f, any: string, options: { id: string; label: string }[]) => (
    <label className="block min-w-0 text-xs text-arc-text-muted">
      {label}
      <SelectBox className="mt-1">
        <select className={`${field} ${selectClass} min-w-0 max-w-full truncate`} value={f[key]} onChange={(e) => set({ [key]: e.target.value })}>
          <option value="">{any}</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </SelectBox>
    </label>
  );
  const recommended = d?.items.find((i) => i.recommended);
  const labels = { ...CATEGORY_LABEL, ...Object.fromEntries((d?.summary ?? []).map((c) => [c.category, c.label])) } as Record<Category, string>;

  return (
    <>
      <PageHeader title="Lab" subtitle="Independent rebuilds in your own editor. Every published exercise is open; ARC never runs or reviews your code." />
      {state.status === "loading" && <LoadingNote what="the Lab" />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">Could not load the Lab</h2>
          <p className="mt-2 text-sm text-arc-text-muted">{state.message} Check your connection and try again.</p>
          <div className="mt-3"><InlineRetry onClick={state.retry} /></div>
        </section>
      )}
      {d && (
        <>
          <section aria-label="Lab progress" className="mb-5 grid gap-3 tablet:grid-cols-3">
            {d.summary.map((c) => (
              <div key={c.category} className="flex flex-col rounded-arc-card border border-arc-border bg-arc-surface p-4">
                <h2 className="font-display text-base font-semibold">{c.label}</h2>
                <p data-meta="count" className="mt-1 text-sm text-arc-text-muted">{c.completed} of {c.total} completed</p>
                {/* Reserved line (from tablet up) so the progress bars of cards in one row line up even when this message wraps. */}
                <p data-meta="unpublished" className={`mt-0.5 text-xs text-arc-text-muted tablet:min-h-9 ${c.unpublished > 0 ? "" : "max-[767px]:hidden"}`}>{c.unpublished > 0 ? `${c.unpublished} more not published yet` : ""}</p>
                <div className="mt-2"><ProgressBar value={c.total ? Math.floor((100 * c.completed) / c.total) : 0} label={`${c.label} progress`} /></div>
                {c.projects.length > 0 && (
                  <ul className="mt-3 space-y-1.5 text-xs text-arc-text-nav">
                    {c.projects.map((p) => <li key={p.project} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3"><span className="min-w-0 break-words">{p.project}</span><span className="text-right tabular-nums">{p.completed} of {p.total}</span></li>)}
                  </ul>
                )}
              </div>
            ))}
          </section>
          {recommended && (
            <section aria-label="Recommended next" className="mb-5 flex flex-wrap items-center gap-3 rounded-arc-card border border-arc-border-strong bg-arc-raised p-4">
              <p className="min-w-0 flex-1 basis-60 text-sm"><span className="font-semibold">Recommended next:</span> {recommended.title}</p>
              <Link to={`/lab/${recommended.id}`} className={`${btnPrimary} max-[767px]:w-full`}>Open recommended exercise</Link>
            </section>
          )}
          <div className="mb-5 grid gap-3 tablet:grid-cols-3">
            {sel("Category", "category", "All categories", CATS.map((c) => ({ id: c, label: labels[c] })))}
            {sel("Skill", "skill", "All skills", d.skills.map((s) => ({ id: s.id, label: s.title })))}
            {sel("Status", "status", "All statuses", [{ id: "not_started", label: "Not started" }, { id: "in_progress", label: "In progress" }, { id: "completed", label: "Completed" }])}
          </div>
          {d.items.length === 0 ? (
            active ? (
              <EmptyState title="No exercises match these filters">
                <button type="button" className={`${btn} mt-2`} onClick={() => setParams(new URLSearchParams())}>Clear filters</button>
              </EmptyState>
            ) : (
              <EmptyState title="No Lab exercises published yet">Exercises appear here when they are published. Nothing in the Lab affects your curriculum progress.</EmptyState>
            )
          ) : (
            CATS.filter((c) => d.items.some((i) => i.category === c)).map((c) => (
              <section key={c} aria-label={labels[c]} className="mb-7">
                <h2 className="mb-2 font-display text-lg font-semibold">{labels[c]}</h2>
                {[...new Set(d.items.filter((i) => i.category === c).map((i) => i.project))].map((p) => (
                  <div key={p} className="mb-4 last:mb-0">
                    <h3 className="mb-1.5 text-xs font-semibold tracking-[0.12em] text-arc-text-muted uppercase">{p}</h3>
                    <ul className="overflow-hidden rounded-arc-card border border-arc-border bg-arc-surface">
                      {d.items.filter((i) => i.category === c && i.project === p).map((i) => <Row key={i.id} i={i} />)}
                    </ul>
                  </div>
                ))}
              </section>
            ))
          )}
        </>
      )}
    </>
  );
}
