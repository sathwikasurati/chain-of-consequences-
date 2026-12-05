import { route } from "@/lib/server/http";
import { destroySession } from "@/lib/server/session";

export const POST = route({ auth: "optional", limit: "auth" }, async ({ session }) => {
  await destroySession(session?.id);
  return { ok: true };
});
