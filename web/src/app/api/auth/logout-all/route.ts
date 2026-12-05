import { route } from "@/lib/server/http";
import { destroySession, revokeAllSessions } from "@/lib/server/session";

/** Invalidates every session of the signed-in user (e.g. after a lost device). */
export const POST = route({ auth: "required", limit: "auth" }, async ({ session }) => {
  const revoked = await revokeAllSessions(session!.user.id);
  await destroySession();
  return { ok: true, revoked };
});
