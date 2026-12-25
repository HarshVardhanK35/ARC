import { NavLink } from "react-router-dom";

// Practice sections (placement decision: tabs inside Practice, no extra main navigation section).
const TABS = [
  { to: "/practice", label: "Exercises", end: true },
  { to: "/practice/interviews", label: "Interviews", end: false },
  { to: "/practice/tracks/experience", label: "Experience", end: false },
  { to: "/practice/tracks/communication", label: "Communication", end: false },
];
export function PracticeTabs() {
  return (
    <nav aria-label="Practice sections" className="mb-5 flex gap-1 overflow-x-auto border-b border-arc-border">
      {TABS.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            `inline-flex min-h-11 flex-none items-center border-b-2 px-3.5 text-sm font-medium whitespace-nowrap ${isActive ? "border-arc-gold text-arc-text" : "border-transparent text-arc-text-nav hover:text-arc-text"}`
          }
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
