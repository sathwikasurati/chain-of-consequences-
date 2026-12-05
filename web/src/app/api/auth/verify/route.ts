import { route } from "@/lib/server/http";
import { verifySiwe } from "@/lib/server/siwe";
import { createSession, getSession, destroySession } from "@/lib/server/session";
import { prisma } from "@/lib/server/db";
import { forbidden } from "@/lib/server/errors";
import { siweVerifySchema } from "@/lib/shared/schemas";

export const POST = route({ auth: "none", limit: "auth", body: siweVerifySchema }, async ({ body }) => {
  const address = await verifySiwe(body.message, body.signature as `0x${string}`);
  const existing = await prisma.user.findUnique({ where: { address } });
  // Demo identities can only be used through Demo Mode, never through a wallet sign-in.
  if (existing?.isDemo) throw forbidden("This address is reserved for a local demo identity.");
  const user = existing ?? (await prisma.user.create({ data: { address } }));
  const old = await getSession();
  if (old) await destroySession(old.id);
  const s = await createSession(user.id);
  return { ok: true, address, csrfToken: s.csrfToken, expiresAt: s.expiresAt.toISOString() };
});
