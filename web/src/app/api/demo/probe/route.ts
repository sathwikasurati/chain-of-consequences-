import { route } from "@/lib/server/http";
import { requireDemo, runProbe } from "@/lib/server/demo";
import { probeSchema } from "@/lib/shared/schemas";

export const POST = route({ auth: "optional", limit: "demo", body: probeSchema }, async ({ body }) => {
  requireDemo();
  return runProbe(body.probe);
});
