import { route } from "@/lib/server/http";
import { requireDemo } from "@/lib/server/demo";
import { personaByKey } from "@/lib/server/personas";
import { demoAccount } from "@/lib/server/chain";
import { demoSignIn } from "@/lib/server/siwe";
import { createSession, destroySession } from "@/lib/server/session";
import { prisma } from "@/lib/server/db";
import { notFound, forbidden } from "@/lib/server/errors";
import { demoLoginSchema } from "@/lib/shared/schemas";

/**
 * Demo Mode only (local chain + localhost). Signs a standard SIWE message with the
 * persona's disposable local key and verifies it through the normal SIWE path.
 * Only seeded, labelled demo users can be reached this way.
 */
export const POST = route({ auth: "optional", limit: "demo", body: demoLoginSchema }, async ({ body, session }) => {
  requireDemo();
  const p = personaByKey(body.persona);
  if (!p) throw notFound("Demo identity");
  const address = await demoSignIn(demoAccount(p.index));
  const user = await prisma.user.findUnique({ where: { address } });
  if (!user || !user.isDemo) throw forbidden("Demo identity is not seeded. Restart the local stack.");
  if (session) await destroySession(session.id);
  const s = await createSession(user.id);
  return { ok: true, address, name: p.name, csrfToken: s.csrfToken };
});
