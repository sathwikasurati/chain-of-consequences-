import "server-only";
import { prisma } from "./db";
import { ApiError } from "./errors";

/**
 * Fixed-window rate limiter backed by PostgreSQL, so limits hold across multiple
 * application instances. One atomic upsert per request.
 */
export async function rateLimit(key: string, limit: number, windowSec: number): Promise<void> {
  const windowMs = windowSec * 1000;
  const start = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitBucket" ("key", "windowStart", "count") VALUES (${key}, ${start}, 1)
    ON CONFLICT ("key", "windowStart") DO UPDATE SET "count" = "RateLimitBucket"."count" + 1
    RETURNING "count"`;
  if (Math.random() < 0.02) {
    await prisma.rateLimitBucket.deleteMany({ where: { windowStart: { lt: new Date(Date.now() - 3_600_000) } } });
  }
  const count = Number(rows[0]?.count ?? 0);
  if (count > limit) {
    const retryAfter = Math.ceil((start.getTime() + windowMs - Date.now()) / 1000);
    throw new ApiError(429, "rate_limited", "Too many requests. Please wait a moment and try again.", { retryAfter });
  }
}

export const LIMITS = {
  auth: { limit: 10, window: 60 },
  event: { limit: 5, window: 60 },
  mutation: { limit: 40, window: 60 },
  read: { limit: 240, window: 60 },
  demo: { limit: 60, window: 60 },
} as const;
export type LimitName = keyof typeof LIMITS;
