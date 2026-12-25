// The one place that talks to the server. Same-origin /api/v1; HttpOnly cookies carry the session.
const BASE = "/api/v1";

export interface ApiFailure {
  status: number; // 0 = server unreachable
  code: string;
  message: string;
  requestId?: string;
  retryAfterSeconds?: number; // from the body or the Retry-After header
  body?: Record<string, unknown>; // the full error response (e.g. stored messages, refreshed exercise)
}

export const isApiFailure = (v: unknown): v is ApiFailure =>
  typeof v === "object" && v !== null && "status" in v && "message" in v;

export const errorMessage = (e: unknown): string =>
  isApiFailure(e) ? e.message : "Something went wrong. Please try again.";

let onExpired: (() => void) | null = null;
export const setSessionExpiredHandler = (fn: (() => void) | null) => {
  onExpired = fn;
};

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  try {
    return await fetch(`${BASE}${path}`, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    const failure: ApiFailure = { status: 0, code: "network", message: "Cannot reach the server. Check your connection." };
    throw failure;
  }
}

const readJson = async (r: Response): Promise<unknown> => {
  try {
    return await r.json();
  } catch {
    return null;
  }
};

// Tabs/calls that need a refresh at the same moment share one request.
let refreshing: Promise<boolean> | null = null;
export function refreshSession(): Promise<boolean> {
  refreshing ??= send("POST", "/auth/refresh")
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

// A 401 on these is a real answer (wrong password / no session), not an expired access token.
const NO_REFRESH = new Set(["/auth/login", "/auth/refresh", "/auth/logout"]);

function retryAfter(res: Response, fromBody?: number): number | undefined {
  if (typeof fromBody === "number" && fromBody >= 0) return fromBody;
  const h = Number(res.headers.get("Retry-After"));
  return Number.isFinite(h) && h >= 0 && res.headers.get("Retry-After") ? h : undefined;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res = await send(method, path, body);
  if (res.status === 401 && !NO_REFRESH.has(path)) {
    if (await refreshSession()) res = await send(method, path, body);
    else onExpired?.();
  }
  const data = (await readJson(res)) as { error?: { code?: string; message?: string; requestId?: string; retryAfterSeconds?: number } } | null;
  if (!res.ok) {
    const failure: ApiFailure = {
      status: res.status,
      code: data?.error?.code ?? "error",
      message: data?.error?.message ?? `Request failed (${res.status})`,
      requestId: data?.error?.requestId,
      retryAfterSeconds: retryAfter(res, data?.error?.retryAfterSeconds),
      body: data && typeof data === "object" ? (data as Record<string, unknown>) : undefined,
    };
    throw failure;
  }
  return data as T;
}

export const api = {
  get: <T>(p: string) => request<T>("GET", p),
  post: <T>(p: string, b?: unknown) => request<T>("POST", p, b),
  patch: <T>(p: string, b?: unknown) => request<T>("PATCH", p, b),
  put: <T>(p: string, b?: unknown) => request<T>("PUT", p, b),
  delete: <T>(p: string, b?: unknown) => request<T>("DELETE", p, b),
};
