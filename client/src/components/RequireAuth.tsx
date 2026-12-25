import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Logo } from "./Logo";

export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") {
    return (
      <div role="status" aria-live="polite" className="grid min-h-screen place-items-center bg-arc-ground text-arc-text-muted">
        <div className="flex items-center gap-3"><Logo wordmark={false} /> Loading…</div>
      </div>
    );
  }
  if (status === "anonymous") return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
