import { Link } from "react-router-dom";
import { Icon } from "../shell/Icon";
import { lateText, plural, type RevisionSummary } from "../../lib/schedule";

// Non-blocking reminder: stays while anything is overdue or due, never hides content, no dismiss control.
export function ReminderBanner({ summary, hideLink = false }: { summary: RevisionSummary | null; hideLink?: boolean }) {
  if (!summary || summary.overdue + summary.due === 0) return null;
  const overdue = summary.overdue > 0;
  return (
    <div role="status" className={`mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-arc-card border bg-arc-raised px-4 py-3.5 ${overdue ? "border-arc-danger/70" : "border-arc-border-strong"}`}>
      <Icon name={overdue ? "alert" : "clock"} size={20} className={overdue ? "text-arc-danger" : "text-arc-text-nav"} />
      <div className="min-w-0 flex-1 basis-56 text-sm">
        <p className="font-bold">{overdue ? `${plural(summary.overdue, "revision")} overdue${summary.due ? `, ${summary.due} due today` : ""}` : `${plural(summary.due, "revision")} due today`}</p>
        <p className="text-xs text-arc-text-muted">{overdue && summary.oldest ? `Oldest: ${summary.oldest.topic}, ${lateText(summary.oldest.daysLate)}.` : "Nothing is overdue."}</p>
      </div>
      {!hideLink && (
        <Link to="/revision" className="inline-flex min-h-11 items-center rounded-arc-button border border-arc-border-strong bg-arc-surface px-4 text-sm font-semibold hover:bg-arc-hover-strong max-[767px]:w-full max-[767px]:justify-center">
          Go to Revision
        </Link>
      )}
    </div>
  );
}
