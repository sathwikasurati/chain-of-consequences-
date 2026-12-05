"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiClientError } from "./api";

export function useApi<T>(url: string | null, opts: { refreshMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiClientError | null>(null);
  const [loading, setLoading] = useState<boolean>(!!url);
  const ctrl = useRef<AbortController | null>(null);

  const latest = useRef<Promise<void> | null>(null);

  /** Resolves once the most recent load has finished, even if this one was superseded. */
  const load = useCallback(async (quiet = false) => {
    let p = fetchOnce(quiet);
    latest.current = p;
    await p;
    while (latest.current && latest.current !== p) {
      p = latest.current;
      await p;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const fetchOnce = async (quiet: boolean) => {
    if (!url) return;
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    if (!quiet) setLoading(true);
    try {
      const d = await api<T>(url, { signal: c.signal });
      setData(d);
      setError(null);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError(e instanceof ApiClientError ? e : new ApiClientError(0, "error", "Unexpected error."));
    } finally {
      if (ctrl.current === c) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const onChange = () => load(true);
    window.addEventListener("coc:changed", onChange);
    const onFocus = () => document.visibilityState === "visible" && load(true);
    document.addEventListener("visibilitychange", onFocus);
    const t = opts.refreshMs ? setInterval(() => document.visibilityState === "visible" && load(true), opts.refreshMs) : null;
    return () => {
      window.removeEventListener("coc:changed", onChange);
      document.removeEventListener("visibilitychange", onFocus);
      if (t) clearInterval(t);
      ctrl.current?.abort();
    };
  }, [load, opts.refreshMs]);

  return { data, error, loading, reload: load, setData };
}
