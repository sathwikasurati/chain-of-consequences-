import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/lib/server/env";
import { prisma } from "@/lib/server/db";
import { errorResponse, clientIp } from "@/lib/server/http";
import { rateLimit, LIMITS } from "@/lib/server/rateLimit";
import { ApiError } from "@/lib/server/errors";
import { processRepoEvent } from "@/lib/server/eventAdapter";

const payload = z.object({
  action: z.string().max(40),
  release: z.object({
    tag_name: z.string().max(40),
    name: z.string().max(160).nullable().optional(),
    body: z.string().max(5000).nullable().optional(),
  }),
  repository: z.object({ full_name: z.string().max(140) }),
});

/**
 * GitHub-style release webhook (HMAC-SHA256 signed with WEBHOOK_SECRET).
 * Severity is read from an explicit marker in the release notes:
 * [critical], [security] or [breaking]. Other releases are acknowledged and ignored.
 */
export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    await rateLimit(`event:ip:${clientIp(req)}`, LIMITS.event.limit, LIMITS.event.window);
    const raw = await req.text();
    if (Buffer.byteLength(raw) > 32 * 1024) throw new ApiError(413, "payload_too_large", "Payload too large.");
    const secret = env().WEBHOOK_SECRET;
    if (!secret) throw new ApiError(503, "webhook_not_configured", "Release webhook is not configured yet.");
    const sig = req.headers.get("x-hub-signature-256") ?? "";
    const expected = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ApiError(401, "bad_signature", "Invalid webhook signature.");
    const delivery = req.headers.get("x-github-delivery") ?? "";
    if (!/^[0-9a-fA-F-]{36}$/.test(delivery)) throw new ApiError(400, "bad_delivery", "Missing delivery ID.");
    const p = payload.parse(JSON.parse(raw));
    if (p.action !== "published") return NextResponse.json({ ignored: "action" });
    const notes = (p.release.body ?? "").toLowerCase();
    const type = notes.includes("[critical]") ? "CRITICAL_RELEASE" : notes.includes("[security]") ? "SECURITY_VULNERABILITY" : notes.includes("[breaking]") ? "BREAKING_RELEASE" : null;
    if (!type) return NextResponse.json({ ignored: "severity" });
    const project = await prisma.project.findFirst({ where: { repoUrl: p.repository.full_name } });
    if (!project) throw new ApiError(404, "unknown_repository", "Repository is not registered.");
    const version = p.release.tag_name.replace(/^v/, "");
    if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.]{1,20})?$/.test(version)) throw new ApiError(400, "bad_version", "Unsupported tag format.");
    const result = await processRepoEvent({
      projectSlug: project.slug, type, version, title: (p.release.name ?? `Release ${version}`).slice(0, 160),
      advisoryId: null, idempotencyKey: delivery.toLowerCase(), source: "WEBHOOK", createdById: null,
    });
    return NextResponse.json({ eventId: result.event.id, status: result.event.status, replayed: result.replayed });
  } catch (e) {
    return errorResponse(e, requestId);
  }
}
