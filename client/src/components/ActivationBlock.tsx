import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { ProgressBar, InlineRetry, Tag, btnPrimary } from "./practice/bits";
import { Icon } from "./shell/Icon";
import { activateSkill, activationText, failureCode, type SkillProgress } from "../lib/progress";
import { formatDateIst } from "../lib/format";

// Prerequisite warning: persistent, never dismissible, never blocks anything. Separate from content-readiness reasons.
export function PrerequisiteNote({ warnings }: { warnings: { id: string; title: string }[] }) {
  if (warnings.length === 0) return null;
  return (
    <p role="note" className="flex items-start gap-2 rounded-arc-button border border-arc-border-strong bg-arc-raised px-3.5 py-2.5 text-[13.5px] text-arc-text-nav">
      <Icon name="info" size={15} className="mt-0.5" />
      <span>
        <span className="font-semibold">Prerequisite not completed:</span>{" "}
        {warnings.map((w, i) => (
          <span key={w.id}>
            {i > 0 && ", "}
            <a href={`#skill-${w.id}`} className="underline decoration-arc-text-muted underline-offset-2">
              {w.title}
            </a>
          </span>
        ))}
        . You can still study this skill.
      </span>
    </p>
  );
}

export const statusLabel = (s: SkillProgress["status"]) => (s === "completed" ? "Job Readiness completed" : s === "active" ? "Active" : "Not started");

// Curriculum open-region block (1B addition): status, progress, activation with its disabled reason, partial publication, updates.
export function ActivationBlock({ skill, onChanged }: { skill: SkillProgress; onChanged: () => void }) {
  const reasonId = useId();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const reason = activationText(skill.activation);
  const canActivate = skill.status === "not_started" && skill.activation.allowed;

  const activate = async () => {
    setBusy(true);
    setNote(null);
    setFailed(false);
    try {
      await activateSkill(skill.id);
    } catch (e) {
      const code = failureCode(e);
      if (code === "another_skill_active" || code === "content_not_ready" || code === "syllabus_not_approved") setNote(code === "another_skill_active" ? "Another skill is active. Refreshed" : "This skill is not ready to activate. Refreshed");
      else {
        setNote("Could not activate the skill.");
        setFailed(true);
      }
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  return (
    <div className="space-y-3 border-b border-arc-border pb-4" aria-label={`Progress for ${skill.title}`} role="group">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Icon name={skill.status === "completed" ? "jr" : skill.status === "active" ? "active" : "lock"} size={15} />
          {statusLabel(skill.status)}
        </span>
        {skill.status === "completed" && skill.completedAt && <span className="text-xs text-arc-text-muted">{formatDateIst(skill.completedAt)}</span>}
        {skill.dual && skill.full?.completedAt && <span className="text-xs text-arc-text-muted">Full syllabus completed {formatDateIst(skill.full.completedAt)}</span>}
        {skill.syllabusApproved && skill.status !== "completed" && skill.topicsPublished < skill.topicsTotal && (
          <span className="text-xs text-arc-text-muted">
            {skill.dual ? "Job Readiness syllabus" : "Syllabus"}: {skill.topicsPublished} of {skill.topicsTotal} topics published
          </span>
        )}
      </div>

      {skill.status !== "not_started" && skill.total > 0 && (
        <div className="max-w-md">
          <ProgressBar value={skill.status === "completed" ? 100 : skill.percent} label={skill.dual ? `${skill.title} Job Readiness progress` : `${skill.title} progress`} />
          <p className="mt-1 text-xs text-arc-text-muted">
            {skill.dual ? "Job Readiness: " : ""}
            {skill.status === "completed" ? "Original completion 100%" : `${skill.percent}%`} · {skill.done} of {skill.total} required
          </p>
        </div>
      )}
      {skill.dual && skill.full && skill.status !== "not_started" && skill.full.total > 0 && (
        <div className="max-w-md">
          <ProgressBar value={skill.full.percent} label={`${skill.title} full syllabus progress`} />
          <p className="mt-1 text-xs text-arc-text-muted">
            Full syllabus: {skill.full.percent}% · {skill.full.done} of {skill.full.total} required
          </p>
        </div>
      )}
      {skill.dual && skill.full && skill.full.pendingUpdates > 0 && (
        <p className="text-sm">
          <Tag dashed icon="plus">
            {skill.full.pendingUpdates} extended {skill.full.pendingUpdates === 1 ? "update" : "updates"} pending
          </Tag>
        </p>
      )}

      {skill.status === "completed" && skill.pendingUpdates > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Tag dashed icon="plus">
            {skill.pendingUpdates} content {skill.pendingUpdates === 1 ? "update" : "updates"} pending
          </Tag>
          <Link to="/learning" className="underline decoration-arc-text-muted underline-offset-2">
            Open lessons
          </Link>
        </p>
      )}

      {skill.status === "not_started" && (
        <div className="flex flex-wrap items-start gap-3">
          <button type="button" className={btnPrimary} disabled={!canActivate || busy} aria-describedby={reason ? reasonId : undefined} onClick={() => void activate()}>
            {busy ? "Activating…" : "Activate skill"}
          </button>
          {reason && (
            <p id={reasonId} className="flex min-w-0 flex-1 basis-56 items-start gap-1.5 pt-2 text-[13px] text-arc-text-muted">
              <Icon name="lock" size={13} className="mt-0.5" />
              <span>{reason}</span>
            </p>
          )}
        </div>
      )}
      {note && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-arc-text-muted">
          <span>{note}</span>
          {failed && <InlineRetry onClick={() => void activate()} />}
        </div>
      )}
      <PrerequisiteNote warnings={skill.prerequisiteWarnings} />
    </div>
  );
}
