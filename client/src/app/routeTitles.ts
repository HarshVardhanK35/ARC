// Document titles and route announcements (WCAG 2.4.2). The shell sets a title for every route from this table the moment the route changes;
// pages then refine it with their own heading once their data has loaded (lesson, exercise, Lab exercise, interview, revision, and so on).
export const SITE = "ARC";
export const fullTitle = (page: string) => `${page} | ${SITE}`;

const EXACT: Record<string, string> = {
  "/login": "Sign in", "/dashboard": "Dashboard", "/curriculum": "Curriculum", "/learning": "Learning", "/practice": "Practice", "/practice/interviews": "Interviews",
  "/practice/tracks/experience": "Experience", "/practice/tracks/communication": "Communication", "/lab": "Lab", "/assessments": "Assessments", "/revision": "Revision",
  "/schedule": "Schedule", "/analytics": "Analytics", "/settings": "Settings",
};
const PATTERNS: [RegExp, string][] = [
  [/^\/learning\/[^/]+\/[^/]+(\/[^/]+)?$/, "Lesson"],
  [/^\/practice\/interviews\/[^/]+$/, "Interview"],
  [/^\/practice\/tracks\/[^/]+\/learn\/[^/]+$/, "Learning unit"],
  [/^\/practice\/tracks\/[^/]+\/q\/[^/]+$/, "Question"],
  [/^\/practice\/[^/]+$/, "Exercise"],
  [/^\/lab\/[^/]+$/, "Lab exercise"],
  [/^\/revision\/[^/]+$/, "Revision session"],
];

export function titleFor(pathname: string): string {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/") return "Dashboard";
  if (EXACT[p]) return EXACT[p];
  return PATTERNS.find(([re]) => re.test(p))?.[1] ?? "Page not found";
}
