import { useRevisionSummary } from "../../hooks/useRevisionSummary";
import { plural } from "../../lib/schedule";
import type { NavId } from "../../app/nav";

// Count badge on the Revision tab: danger when anything is overdue, neutral when only due today, hidden at 0. Announced to screen readers.
export function NavBadge({ id }: { id: NavId }) {
  const { summary } = useRevisionSummary();
  if (id !== "revision" || !summary) return null;
  const total = summary.overdue + summary.due;
  if (total === 0) return null;
  const danger = summary.overdue > 0;
  return (
    <>
      <span aria-hidden="true" className={`inline-flex h-[19px] min-w-[19px] items-center justify-center rounded-full border-[1.5px] px-1 text-[11px] font-bold ${danger ? "border-arc-danger text-arc-danger" : "border-arc-border-strong text-arc-text-nav"}`}>
        {total}
      </span>
      <span className="sr-only">
        {plural(total, "revision")} due, {summary.overdue} overdue
      </span>
    </>
  );
}
