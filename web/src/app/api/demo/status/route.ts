import { route } from "@/lib/server/http";
import { demoStatus, requireDemo } from "@/lib/server/demo";

export const GET = route({ auth: "optional", limit: "demo" }, async () => {
  requireDemo();
  return demoStatus();
});
