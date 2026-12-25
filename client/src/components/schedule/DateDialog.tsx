import { useId, useState, type ReactNode } from "react";
import { ConfirmDialog } from "../ConfirmDialog";

// Pick a new IST calendar date (today or later). Reuses the shared dialog: focus on Cancel, Tab trapped, Esc cancels.
export function DateDialog({ title, children, today, initial, busy, error, onSave, onCancel }: { title: string; children?: ReactNode; today: string; initial?: string; busy?: boolean; error?: string | null; onSave: (date: string) => void; onCancel: () => void }) {
  const id = useId();
  const [date, setDate] = useState(initial && initial >= today ? initial : "");
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today;
  return (
    <ConfirmDialog title={title} confirmLabel="Save date" onCancel={onCancel} onConfirm={() => onSave(date)} busy={busy} confirmDisabled={!valid}>
      {children && <div className="mb-3">{children}</div>}
      <label htmlFor={id} className="block text-sm text-arc-text">
        New date (today or later)
      </label>
      <input id={id} type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 min-h-11 w-full rounded-arc-control border border-arc-border-strong bg-arc-ground px-3 text-base text-arc-text" />
      {error && (
        <p role="alert" className="mt-2 text-sm text-arc-danger">
          {error}
        </p>
      )}
    </ConfirmDialog>
  );
}
