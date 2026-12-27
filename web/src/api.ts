// Thin client for the AgentCounselor API. Every call goes to the real server; nothing is simulated.

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(status: number, code: string, message: string, details: unknown) {
    super(message || `Request failed (${status})`);
    this.status = status;
    this.code = code || "ERROR";
    this.details = details ?? null;
  }
}

/**
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 * @param {Record<string,string>} [headers]
 */
export async function api<T = unknown>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  if (method !== "GET" && csrfToken) h["x-csrf-token"] = csrfToken;
  let res: Response;
  try {
    res = await fetch(path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "NETWORK", "The server could not be reached. Check your connection and try again.", null);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  // A gate DENY is a normal, recorded outcome (HTTP 403 with a decision), not an exception.
  if (res.ok || (res.status === 403 && data && typeof data === "object" && "decision" in data)) return data as T;
  const err = data && typeof data === "object" && "error" in data && (data as { error: unknown }).error && typeof (data as { error: unknown }).error === "object"
    ? ((data as { error: Record<string, unknown> }).error as { code?: unknown; message?: unknown; details?: unknown })
    : {};
  throw new ApiError(res.status, typeof err.code === "string" ? err.code : "ERROR", typeof err.message === "string" ? err.message : "", err.details);
}

export const get = <T = unknown>(path: string): Promise<T> => api<T>("GET", path);
export const post = <T = unknown>(path: string, body: unknown = {}, headers?: Record<string, string>): Promise<T> => api<T>("POST", path, body, headers);
export const patch = <T = unknown>(path: string, body: unknown): Promise<T> => api<T>("PATCH", path, body);
export const put = <T = unknown>(path: string, body: unknown): Promise<T> => api<T>("PUT", path, body);

/** Execute with a fresh idempotency key per click; a double-click reuses the same key. */
export function execute<T = unknown>(path: string): Promise<T> {
  const key = `ui-${crypto.randomUUID()}`;
  return api<T>("POST", path, {}, { "idempotency-key": key });
}

/** Download a server response as a file (evidence packages, trusted keys). */
export async function download(path: string, fallbackName: string): Promise<string> {
  const res = await fetch(path, { credentials: "same-origin" });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      message = (await res.json() as { error: { message: string } }).error.message;
    } catch {
      /* keep default */
    }
    throw new ApiError(res.status, "DOWNLOAD_FAILED", message, null);
  }
  const disposition = res.headers.get("content-disposition") || "";
  const match = /filename="([^"]+)"/.exec(disposition);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = match ? (match[1] ?? fallbackName) : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return a.download;
}
