import "server-only";
import type { MemberRole } from "@/generated/prisma/client";
import { forbidden, unauthorized } from "./errors";
import type { SessionUser } from "./session";

export function hasProjectRole(user: SessionUser | null | undefined, projectId: string, roles: MemberRole[]): boolean {
  if (!user) return false;
  return user.memberships.some((m) => m.projectId === projectId && roles.includes(m.role));
}

export function requireUser(user: SessionUser | null | undefined): SessionUser {
  if (!user) throw unauthorized();
  return user;
}

export function requireProjectRole(user: SessionUser | null | undefined, projectId: string, roles: MemberRole[], message?: string) {
  const u = requireUser(user);
  if (!hasProjectRole(u, projectId, roles)) {
    throw forbidden(message ?? `This action requires the ${roles.join(" or ").toLowerCase()} role for this project.`);
  }
  return u;
}

export const sameAddress = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * Maintainer approval rights are per commitment: the user must be a maintainer
 * member of the funding project AND be the maintainer address recorded on-chain.
 * A maintainer of Project B gains nothing on Project C.
 */
export function canReviewCommitment(user: SessionUser | null | undefined, c: { projectId: string; maintainerAddress: string }) {
  return !!user && hasProjectRole(user, c.projectId, ["MAINTAINER"]) && sameAddress(user.address, c.maintainerAddress);
}

/** Who may read the details of a submission (description, rejection reason). */
export function canViewSubmission(
  user: SessionUser | null | undefined,
  s: { contributorId: string; commitment: { projectId: string } },
) {
  if (!user) return false;
  return user.id === s.contributorId || user.isAdmin || hasProjectRole(user, s.commitment.projectId, ["OWNER", "MAINTAINER"]);
}
