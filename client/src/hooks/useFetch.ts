import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, isApiFailure } from "../lib/api";

export type FetchState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; message: string; httpStatus: number | null };

// Loads data when `key` changes; `retry` runs the same request again. Late answers for an old key are ignored.
// `refresh` reloads quietly (no loading state; failures are ignored) and also runs when the tab becomes visible again,
// so a second device's changes appear without a manual reload.
export function useFetch<T>(load: () => Promise<T>, key: string, opts?: { refreshOnVisible?: boolean }): FetchState<T> & { retry: () => void; refresh: () => void } {
  const [state, setState] = useState<FetchState<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const keyRef = useRef(key);
  keyRef.current = key;

  useEffect(() => {
    let current = true;
    setState({ status: "loading" });
    load().then(
      (data) => current && setState({ status: "ready", data }),
      (e: unknown) => current && setState({ status: "error", message: errorMessage(e), httpStatus: isApiFailure(e) ? e.status : null })
    );
    return () => {
      current = false;
    };
    // `load` is recreated each render by callers; `key` and `attempt` define when to fetch.
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const refresh = useCallback(() => {
    const k = keyRef.current;
    loadRef.current().then(
      (data) => keyRef.current === k && setState({ status: "ready", data }),
      () => undefined
    );
  }, []);

  const visible = opts?.refreshOnVisible;
  useEffect(() => {
    if (!visible) return;
    const on = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [visible, refresh]);

  return { ...state, retry, refresh };
}
