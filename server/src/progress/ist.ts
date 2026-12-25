// Fixed IST (Asia/Kolkata) date handling for Phase 4. Dates are plain "YYYY-MM-DD" strings, so adding days never meets DST.
// ARC is a personal app: there is no timezone setting. (The Phase 3 AI daily cap uses User.timezone, which defaults to the same zone.)
export const APP_TIMEZONE = "Asia/Kolkata";
export const REVISION_OFFSETS = [0, 1, 3, 7, 14, 30];

export function istDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
