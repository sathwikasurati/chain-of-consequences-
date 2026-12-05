import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { MemberRole } from "@/generated/prisma/client";
import { prisma } from "./db";
import { env } from "./env";

export type SessionUser = {
  id: string;
  address: `0x${string}`;
  displayName: string | null;
  isAdmin: boolean;
  isDemo: boolean;
  memberships: { projectId: string; slug: string; label: string; role: MemberRole }[];
};

export type ActiveSession = { id: string; csrfToken: string; expiresAt: Date; user: SessionUser };

export function cookieName(): string {
  // The __Host- prefix forces Secure, Path=/ and no Domain attribute (HTTPS only).
  return env().secureCookies ? "__Host-coc_session" : "coc_session";
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function createSession(userId: string): Promise<{ token: string; csrfToken: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const csrfToken = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + env().SESSION_TTL_HOURS * 3_600_000);
  await prisma.session.create({
    data: { tokenHash: sha256(token), csrfToken, userId, expiresAt, chainId: env().CHAIN_ID },
  });
  const jar = await cookies();
  jar.set(cookieName(), token, {
    httpOnly: true,
    secure: env().secureCookies,
    sameSite: "strict",
    path: "/",
    expires: expiresAt,
  });
  return { token, csrfToken, expiresAt };
}

export async function getSession(): Promise<ActiveSession | null> {
  if (env().showcaseMode) return null;
  const jar = await cookies();
  const token = jar.get(cookieName())?.value;
  if (!token || token.length > 100) return null;
  const s = await prisma.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: { include: { memberships: { include: { project: true } } } } },
  });
  if (!s || s.revokedAt || s.expiresAt < new Date() || s.chainId !== env().CHAIN_ID) return null;
  // Demo identities are only valid while Demo Mode is enabled.
  if (s.user.isDemo && !env().demoEnabled) return null;
  return {
    id: s.id,
    csrfToken: s.csrfToken,
    expiresAt: s.expiresAt,
    user: {
      id: s.user.id,
      address: s.user.address as `0x${string}`,
      displayName: s.user.displayName,
      isAdmin: s.user.isAdmin,
      isDemo: s.user.isDemo,
      memberships: s.user.memberships.map((m) => ({
        projectId: m.projectId, slug: m.project.slug, label: m.project.label, role: m.role,
      })),
    },
  };
}

export async function destroySession(sessionId?: string): Promise<void> {
  if (env().showcaseMode) return;
  if (sessionId) {
    await prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
  const jar = await cookies();
  jar.set(cookieName(), "", {
    httpOnly: true, secure: env().secureCookies, sameSite: "strict", path: "/", expires: new Date(0),
  });
}

export async function revokeAllSessions(userId: string): Promise<number> {
  const r = await prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  return r.count;
}
