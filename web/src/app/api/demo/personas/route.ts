import { route } from "@/lib/server/http";
import { demoPersonas } from "@/lib/server/personas";
import { requireDemo } from "@/lib/server/demo";

export const GET = route({ auth: "none" }, async () => {
  requireDemo();
  return {
    personas: demoPersonas().map((p) => ({
      key: p.key, name: p.name, title: p.title, address: p.address,
      roles: p.memberships.flatMap((m) => m.roles.map((r) => `${r.toLowerCase()} of ${m.project}`)),
    })),
  };
});
