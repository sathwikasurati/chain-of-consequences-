// Minimal HTTP client for the API tests: keeps the session cookie and CSRF token.
import { expect } from "vitest";

export const BASE = process.env.COC_BASE_URL ?? "http://localhost:3000";
export const ORIGIN = new URL(BASE).origin;

export class Client {
  cookie = "";
  csrf = "";
  constructor(public name: string, public ip = `10.0.0.${Math.floor(Math.random() * 200) + 2}`) {}
  async req(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string>; noCsrf?: boolean; origin?: string | null } = {}) {
    const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
    const headers: Record<string, string> = { Accept: "application/json", "X-Forwarded-For": this.ip, ...(opts.headers ?? {}) };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (method !== "GET" && opts.origin !== null) headers.Origin = opts.origin ?? ORIGIN;
    if (method !== "GET" && this.csrf && !opts.noCsrf) headers["x-csrf-token"] = this.csrf;
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await fetch(BASE + path, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, redirect: "manual" });
    const set = res.headers.get("set-cookie");
    if (set) {
      const m = /(?:__Host-)?coc_session=([^;]*)/.exec(set);
      if (m) this.cookie = m[1] ? `${set.startsWith("__Host-") ? "__Host-" : ""}coc_session=${m[1]}` : "";
    }
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, json, headers: res.headers };
  }
  async login(persona: string) {
    const r = await this.req("/api/demo/login", { body: { persona } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    this.csrf = r.json.csrfToken;
    return r.json;
  }
}
