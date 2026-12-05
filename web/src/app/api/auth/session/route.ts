import { route } from "@/lib/server/http";

export const GET = route({ auth: "optional" }, async ({ session }) => {
  if (!session) return { user: null, csrfToken: null };
  return { user: session.user, csrfToken: session.csrfToken, expiresAt: session.expiresAt.toISOString() };
});
