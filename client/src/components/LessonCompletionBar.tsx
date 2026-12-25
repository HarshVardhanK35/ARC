import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmDialog } from "./ConfirmDialog";
import { Icon } from "./shell/Icon";
import { btn, btnPrimary } from "./practice/bits";
import { useBreakpoint } from "../hooks/useBreakpoint";
import { useFocus } from "../context/FocusContext";
import { errorMessage } from "../lib/api";
import { formatDateIst } from "../lib/format";
import { stickyBottom } from "../lib/layout";
import { completeLesson, failureCode, undoLesson, type LessonProgress } from "../lib/progress";

// Lesson completion (manual, self-attested) with a confirmed undo. Same pattern as the exercise completion bar: compact wording on
// mobile, flush sticky bar. Reading is never blocked; only recording completion needs the skill to be active.
export function LessonCompletionBar({ lp, onChanged, sticky = true }: { lp: LessonProgress; onChanged: () => void; sticky?: boolean }) {
  const bp = useBreakpoint();
  const { focus } = useFocus();
  const mobile = bp === "mobile";
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setSure(false), [lp.state]);
  if (lp.fixture) return null;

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

  const cls = `${sticky ? "sticky z-10 mt-5" : ""} border-t border-arc-border bg-arc-bar px-4 ${mobile ? "py-2" : "py-3"} tablet:px-5 desktop:px-6`;
  const style = { ...(sticky ? stickyBottom(bp) : {}), paddingBottom: focus && mobile ? "max(8px, env(safe-area-inset-bottom))" : undefined };
  const completed = lp.state === "completed";

  return (
    <div className={cls} style={style} role="region" aria-label="Lesson completion">
      {completed ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="inline-flex items-center gap-2 text-sm">
            <Icon name="check" size={16} />
            <span>
              <span className="font-medium">Completed</span> {formatDateIst(lp.completedAt)}
            </span>
          </p>
          {lp.canUndo && (
            <button type="button" className={btn} disabled={busy} onClick={() => setConfirm(true)}>
              Mark as not completed
            </button>
          )}
        </div>
      ) : lp.canComplete ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <label className="flex min-h-11 min-w-0 flex-1 basis-56 items-center gap-3 text-sm">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="h-5 w-5 flex-none accent-[var(--arc-gold)]" />I completed this lesson
          </label>
          <button type="button" className={`${btnPrimary} ${mobile ? "w-full" : "flex-none"}`} disabled={!sure || busy} onClick={() => void run("record completion", () => completeLesson(lp.topicId))}>
            {mobile ? "Mark completed" : "Mark lesson completed"}
          </button>
        </div>
      ) : (
        <p className="flex items-start gap-2 text-sm text-arc-text-muted">
          <Icon name="lock" size={15} className="mt-0.5" />
          <span>
            Activate {lp.skill.title} to record completion.{" "}
            <Link to="/curriculum" className="text-arc-text underline decoration-arc-text-muted underline-offset-2">
              Open Curriculum
            </Link>
          </span>
        </p>
      )}
      {note && (
        <p role="alert" className="mt-1 text-sm text-arc-text-muted">
          {note}
        </p>
      )}
      {confirm && (
        <ConfirmDialog title="Mark as not completed?" confirmLabel="Mark as not completed" busy={busy} onCancel={() => setConfirm(false)} onConfirm={() => void run("undo completion", () => undoLesson(lp.topicId))}>
          Mark this lesson as not completed? Its pending revisions are suspended and come back if you complete it again. Completed revisions are kept.
        </ConfirmDialog>
      )}
    </div>
  );
}
