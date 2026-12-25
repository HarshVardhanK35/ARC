// Display formats approved in D6: "23 Dec 2026" and "21:04" (24-hour), in the browser's local time zone. Stored timestamps stay UTC.
export const formatDate = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

export const formatTime = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
};

// D1: the schema values stay; only the display labels change.
export const importanceLabel = (v: string): string => (v === "essential" ? "Essential" : v === "important" ? "Important" : v === "optional" ? "Optional" : v);
export const capitalize = (v: string): string => v.charAt(0).toUpperCase() + v.slice(1);
export const typeLabel = (v: string): string => capitalize(v);
export const difficultyLabel = (v: string): string => capitalize(v);
export const statusLabel = (v: string): string => (v === "not_started" ? "Not started" : v === "in_progress" ? "In progress" : v === "completed" ? "Completed" : v);

// Phase 4: all dates are IST. A plain "YYYY-MM-DD" day is formatted without any time zone conversion; a timestamp is shown in IST.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const formatDay = (day: string | null | undefined): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
};
export const formatDateIst = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};

// Appends the "saved" reassurance only when the message does not already say it (server error messages usually do).
export const withSavedNote = (message: string, note: string): string => (/\bsaved\b/i.test(message) ? message : `${message} ${note}`);
