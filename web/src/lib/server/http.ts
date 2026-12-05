import "server-only";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { ApiError, unauthorized, forbidden } from "./errors";
import { env } from "./env";
import { LIMITS, rateLimit, type LimitName } from "./rateLimit";
import { getSession, type ActiveSession } from "./session";

const MAX_BODY_BYTES = 16 * 1024;

type Options<B> = {
  /** "required" rejects anonymous callers; "optional" loads the session if present. */
  auth?: "required" | "optional" | "none";
  limit?: LimitName;
  body?: ZodType<B>;
  maxBodyBytes?: number;
};

export type Ctx<B, P> = {
  req: NextRequest;
  session: ActiveSession | null;
  body: B;
  params: P;
  ip: string;
};

/**
 * Best-effort client address. Next.js only fills X-Forwarded-For from the socket when
 * the client did not send one, so without a trusted reverse proxy this value can be
 * spoofed. That is why every limit also has a global bucket (see route()) and why
 * production deployments must run behind a proxy that overwrites the header
 * and appends the real client address (the right-most entry is the one it observed).
 */
export function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  const last = fwd?.split(",").pop()?.trim();
  return (last || "unknown").slice(0, 64);
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Same-origin check for every state-changing request (CSRF defence in depth). */
function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin) {
    if (origin !== env().appOrigin) throw forbidden("Cross-origin request rejected.");
    return;
  }
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") throw forbidden("Cross-origin request rejected.");
  if (!site) throw forbidden("Missing Origin header.");
}

export function json(data: unknown, init?: ResponseInit) {
  const res = NextResponse.json(data, init);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export function errorResponse(err: unknown, requestId: string) {
  if (err instanceof ApiError) {
    const res = json({ error: { code: err.code, message: err.message, details: err.details } }, { status: err.status });
    if (err.status === 429 && typeof err.details?.retryAfter === "number") res.headers.set("Retry-After", String(err.details.retryAfter));
    return res;
  }
  if (err instanceof ZodError) {
    return json(
      {
        error: {
          code: "validation_failed",
          message: "Some fields are not valid.",
          details: { fields: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
        },
      },
      { status: 400 },
    );
  }
  // Log a sanitised summary only: no request bodies, cookies or stack traces in responses.
  const msg = err instanceof Error ? err.message.split("\n")[0].slice(0, 300) : "unknown";
  console.error(`[api] ${requestId} unhandled error: ${msg}`);
  return json({ error: { code: "internal_error", message: "Something went wrong on our side.", requestId } }, { status: 500 });
}

async function readJson(req: NextRequest, maxBytes: number): Promise<unknown> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new ApiError(415, "unsupported_media_type", "Requests must be sent as application/json.");
  }
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new ApiError(413, "payload_too_large", "Request body is too large.");
  const text = await req.text();
  if (Buffer.byteLength(text) > maxBytes) throw new ApiError(413, "payload_too_large", "Request body is too large.");
  if (!text) return {};
  try {
    // JSON.parse never invokes constructors; prototype keys are stripped below.
    return JSON.parse(text, (k, v) => (k === "__proto__" || k === "constructor" || k === "prototype" ? undefined : v));
  } catch {
    throw new ApiError(400, "invalid_json", "Request body is not valid JSON.");
  }
}

/**
 * Wraps an App Router handler with: rate limiting, session loading, CSRF + origin
 * checks for mutations, strict body validation, and safe error responses.
 */
export function route<B = undefined, P extends Record<string, string> = Record<string, never>>(
  opts: Options<B>,
  handler: (ctx: Ctx<B, P>) => Promise<Response | unknown>,
) {
  return async (req: NextRequest, context: { params: Promise<P> }) => {
    const requestId = randomUUID();
    try {
      const ip = clientIp(req);
      const mutating = req.method !== "GET" && req.method !== "HEAD";
      if (env().showcaseMode) {
        if (mutating && req.nextUrl.pathname !== "/api/auth/logout") {
          throw new ApiError(503, "local_only", "On-chain transactions and database writes are local-only in this public showcase.");
        }
      } else {
        const limitName: LimitName = opts.limit ?? (mutating ? "mutation" : "read");
        const l = LIMITS[limitName];
        await rateLimit(`${limitName}:ip:${ip}`, l.limit, l.window);
        // Global backstop so a spoofed address cannot bypass limits entirely.
        await rateLimit(`${limitName}:global`, l.limit * 25, l.window);
      }

      const auth = opts.auth ?? "optional";
      const session = auth === "none" ? null : await getSession();
      if (auth === "required" && !session) throw unauthorized();
      if (session && !env().showcaseMode) {
        const limitName: LimitName = opts.limit ?? (mutating ? "mutation" : "read");
        const l = LIMITS[limitName];
        await rateLimit(`${limitName}:user:${session.user.id}`, l.limit, l.window);
      }

      if (mutating) {
        assertSameOrigin(req);
        if (session) {
          const sent = req.headers.get("x-csrf-token") ?? "";
          if (!safeEqual(sent, session.csrfToken)) throw forbidden("Missing or invalid CSRF token. Refresh the page and try again.");
        }
      }

      let body = undefined as B;
      if (opts.body) {
        const raw = await readJson(req, opts.maxBodyBytes ?? MAX_BODY_BYTES);
        body = opts.body.parse(raw);
      }
      const params = (await context.params) ?? ({} as P);
      const result = await handler({ req, session, body, params, ip });
      if (result instanceof Response) {
        result.headers.set("Cache-Control", "no-store");
        return result;
      }
      return json(result ?? { ok: true });
    } catch (err) {
      return errorResponse(err, requestId);
    }
  };
}
