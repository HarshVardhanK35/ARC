import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PageHeader } from "../components/PageHeader";
import { InlineRetry, Tag, btn, btnPrimary } from "../components/practice/bits";
import { Md } from "../components/practice/Markdown";
import { useFetch } from "../hooks/useFetch";
import { errorMessage } from "../lib/api";
import { formatDateIst } from "../lib/format";
import { completeTrackUnit, getTrackUnit, OWNERSHIP_LABEL, undoTrackUnit, type TrackUnit as Unit } from "../lib/tracks";
import { LoadingNote } from "./Curriculum";

export default function TrackUnit() {
  const { kind = "experience", unitId = "" } = useParams();
  const state = useFetch(() => getTrackUnit(unitId), `unit:${unitId}`);
  const [unit, setUnit] = useState<Unit | null>(null);
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmUndo, setConfirmUndo] = useState(false);
  useEffect(() => {
    if (state.status === "ready") setUnit(state.data);
  }, [state.status === "ready" ? state.data : null]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = `/practice/tracks/${kind}`;

  const act = async (fn: () => Promise<Unit>) => {
    setBusy(true);
    setErr(null);
    try {
      setUnit(await fn());
      setTicked(false);
    } catch (e) {
      setErr(`${errorMessage(e)} Nothing was changed.`);
    } finally {
      setBusy(false);
      setConfirmUndo(false);
    }
  };

  return (
    <>
      <PageHeader title={unit?.title ?? "Learning"} subtitle={unit ? `${unit.track.title}${unit.track.kind === "experience" ? ` · ${OWNERSHIP_LABEL[unit.ownership]}` : ""}` : undefined}>
        <Link to={back} className={btn}>Back to list</Link>
      </PageHeader>
      {state.status === "loading" && <LoadingNote what="learning" />}
      {state.status === "error" && (
        <section role="alert" className="rounded-arc-card border border-arc-danger/60 bg-arc-surface p-5">
          <h2 className="text-base font-medium">{state.httpStatus === 404 ? "This learning unit is not available." : "Could not load this learning unit"}</h2>
          {state.httpStatus !== 404 && <p className="mt-2 text-sm text-arc-text-muted">{state.message} Check your connection and try again.</p>}
          <div className="mt-3">{state.httpStatus === 404 ? <Link to={back} className={btn}>Back to the list</Link> : <InlineRetry onClick={state.retry} />}</div>
        </section>
      )}
      {unit && (
        <>
          {unit.fixture && <p className="mb-3"><Tag dashed>Fixture</Tag></p>}
          <article className="max-w-[720px]"><Md source={unit.markdown} title={unit.title} /></article>
          <section aria-label="Completion" className="mt-8 max-w-[720px] rounded-arc-card border border-arc-border bg-arc-surface p-4">
            {unit.completed ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 basis-56 text-sm">Studied {formatDateIst(unit.completedAt)}</p>
                <button type="button" className={btn} disabled={busy} onClick={() => setConfirmUndo(true)}>Mark as not studied</button>
              </div>
            ) : (
              <>
                <label className="flex items-start gap-3 text-sm">
                  <input type="checkbox" className="mt-1 size-5" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
                  I studied this unit. Written answers linked to it unlock afterwards.
                </label>
                <button type="button" className={`${btnPrimary} mt-3 max-[767px]:w-full`} disabled={!ticked || busy} onClick={() => void act(() => completeTrackUnit(unit.id))}>Mark as studied</button>
              </>
            )}
            {err && <p role="alert" className="mt-3 text-sm text-arc-danger">{err}</p>}
          </section>
          <nav aria-label="Units" className="mt-6 flex max-w-[720px] flex-wrap justify-between gap-3">
            {unit.previous ? <Link to={`/practice/tracks/${kind}/learn/${unit.previous.id}`} className={btn}>Previous: {unit.previous.title}</Link> : <span />}
            {unit.next ? <Link to={`/practice/tracks/${kind}/learn/${unit.next.id}`} className={btn}>Next: {unit.next.title}</Link> : <span />}
          </nav>
        </>
      )}
      {confirmUndo && unit && (
        <ConfirmDialog title="Mark as not studied?" confirmLabel="Mark as not studied" onCancel={() => setConfirmUndo(false)} onConfirm={() => void act(() => undoTrackUnit(unit.id))} busy={busy}>
          Written answers linked to this unit lock again until you mark it as studied. Your earlier answers and evaluations are kept.
        </ConfirmDialog>
      )}
    </>
  );
}
