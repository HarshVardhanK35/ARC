import { useState, type FormEvent } from "react";
import { usePageTitle } from "../hooks/usePageTitle";
import { Eye, EyeOff } from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Logo } from "../components/Logo";
import { useAuth } from "../context/AuthContext";
import { errorMessage } from "../lib/api";

export default function Login() {
  usePageTitle("Sign in");
  const { status, login } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/dashboard";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  if (status === "authenticated") return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const field = "mt-1 block min-h-11 w-full rounded-lg border border-arc-border-strong bg-arc-raised px-3 text-arc-text placeholder:text-arc-text-muted focus:border-arc-gold";

  return (
    <main className="grid min-h-screen place-items-center bg-arc-ground px-4 text-arc-text">
      <form onSubmit={submit} className="w-full max-w-sm rounded-arc-panel border border-arc-border bg-arc-surface p-6" aria-labelledby="login-title">
        <div className="flex justify-center">
          <Logo variant="stacked" />
        </div>
        <h1 id="login-title" className="mt-6 font-display text-xl font-semibold">Sign in</h1>
        <label className="mt-4 block text-sm">
          Email
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
        </label>
        <label className="mt-4 block text-sm">
          Password
          <span className="relative mt-1 block">
            <input type={show ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={field + " mt-0 pr-12"} />
            <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-arc-text-muted hover:text-arc-text">
              {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </span>
        </label>
        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-arc-danger/40 bg-arc-danger/10 px-3 py-2 text-sm text-arc-danger">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className="mt-6 min-h-11 w-full rounded-arc-button bg-arc-gold font-medium text-arc-ground disabled:opacity-60">
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
