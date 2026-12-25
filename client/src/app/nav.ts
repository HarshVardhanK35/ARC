// Navigation model (from the approved B2 handoff). Ten destinations: the nine approved ones plus Lab (a dedicated section, approved for Phase 4 Batch 5).
export type NavId = "dashboard" | "curriculum" | "learning" | "practice" | "lab" | "assessments" | "revision" | "schedule" | "analytics" | "settings";

export const LABEL: Record<NavId, string> = {
  dashboard: "Dashboard", curriculum: "Curriculum", learning: "Learning", practice: "Practice", lab: "Lab", assessments: "Assessments",
  revision: "Revision", schedule: "Schedule", analytics: "Analytics", settings: "Settings",
};

export const pathFor = (id: NavId) => `/${id}`;

/** All ten destinations. */
export const ALL_IDS: NavId[] = ["dashboard", "curriculum", "learning", "practice", "lab", "assessments", "revision", "schedule", "analytics", "settings"];

/** Desktop top bar: nine tabs. Settings is reached from the account menu instead. A divider follows each id in DIVIDER_AFTER. */
export const DESKTOP_ORDER: NavId[] = ALL_IDS.filter((id) => id !== "settings");
export const DIVIDER_AFTER: ReadonlySet<NavId> = new Set<NavId>(["dashboard", "practice", "revision"]);

/** Tablet tab strip and mobile bottom bar: the daily workflow. */
export const PRIMARY: NavId[] = ["dashboard", "schedule", "learning", "practice", "revision"];
/** Mobile menu sheet, and the rest of the tablet launcher. */
export const SECONDARY: NavId[] = ["lab", "curriculum", "assessments", "analytics", "settings"];
export const LAUNCHER_ORDER: NavId[] = [...PRIMARY, ...SECONDARY];

/** The section a route belongs to (so /learning/js/closures is Learning), or null (login, not found). */
export function navIdFor(pathname: string): NavId | null {
  const seg = pathname.split("/")[1];
  return (ALL_IDS as string[]).includes(seg) ? (seg as NavId) : null;
}
