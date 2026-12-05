import { route } from "@/lib/server/http";
import { resetDemo, requireDemo } from "@/lib/server/demo";

/**
 * Development-only: reverts the LOCAL chain to its post-deployment snapshot and clears
 * chain-linked demo records. Unavailable unless Demo Mode is enabled, which itself
 * requires chain 31337 and a localhost APP_URL.
 */
export const POST = route({ auth: "optional", limit: "auth" }, async () => {
  requireDemo();
  return resetDemo();
});
