import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useFetch } from "./useFetch";
import { getRevisionSummary, type RevisionSummary } from "../lib/schedule";

// Due and overdue counts for the Revision tab badge and the reminder banners. Refetched when the route changes, when the tab becomes
// visible again, and whenever a page that changes revisions calls refresh(). Reminders never block anything.
const Ctx = createContext<{ summary: RevisionSummary | null; refresh: () => void }>({ summary: null, refresh: () => undefined });

export function RevisionSummaryProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const state = useFetch(getRevisionSummary, "revision-summary", { refreshOnVisible: true });
  useEffect(() => state.refresh(), [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Ctx.Provider value={{ summary: state.status === "ready" ? state.data : null, refresh: state.refresh }}>{children}</Ctx.Provider>;
}
export const useRevisionSummary = () => useContext(Ctx);
