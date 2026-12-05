"use client";

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { fields?: { path: string; message: string }[]; revert?: string; [k: string]: unknown },
  ) {
    super(message);
  }
}

let csrfToken: string | null = null;
export function setCsrfToken(t: string | null) {
  csrfToken = t;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET" && csrfToken) headers["x-csrf-token"] = csrfToken;
  let res: Response;
  try {
    res = await fetch(path, {
      method, headers, credentials: "same-origin", signal: opts.signal,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiClientError(0, "network", "The server could not be reached. Check that the application is running.");
  }
  let data: any;
  try {
    data = await res.json();
  } catch (e) {
    // An aborted read must not turn into an empty "successful" payload.
    if ((e as Error).name === "AbortError" || opts.signal?.aborted) throw e;
    if (res.ok) throw new ApiClientError(res.status, "invalid_response", "The server sent a response that could not be read.");
    data = {};
  }
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiClientError(res.status, err.code ?? "error", err.message ?? `Request failed (${res.status}).`, err.details);
  }
  return data as T;
}

/** Notify every data hook on the page that server state changed. */
export function announceChange() {
  window.dispatchEvent(new Event("coc:changed"));
}
