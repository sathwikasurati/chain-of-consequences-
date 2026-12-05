import { route } from "@/lib/server/http";
import { prisma } from "@/lib/server/db";
import { syncChain } from "@/lib/server/indexer";
import { getDeployment } from "@/lib/server/chain";
import { displayStatus } from "@/lib/shared/domain";
import { hasProjectRole } from "@/lib/server/authz";

export const GET = route({ auth: "optional" }, async ({ session }) => {
  await syncChain();
  const d = getDeployment();
  const user = session?.user ?? null;
  const projects = await prisma.project.findMany({
    orderBy: { slug: "asc" },
    include: {
      dependencies: { include: { dependsOn: true } },
      dependents: { include: { project: true } },
      members: { include: { user: true } },
      commitments: {
        where: { contractAddress: d?.registry ?? "none", onchainId: { not: null } },
        select: { id: true, onchainId: true, title: true, status: true, deadline: true, triggerType: true, amount: true, parentId: true, sourceProject: { select: { slug: true } } },
        orderBy: { onchainId: "asc" },
      },
      events: { orderBy: { createdAt: "desc" }, take: 10 },
    },
  });
  const now = new Date();
  return {
    projects: projects.map((p) => {
      // Maintainer details are shown only to signed-in members of the project and admins.
      const team = !!user && (user.isAdmin || hasProjectRole(user, p.id, ["OWNER", "MAINTAINER"]));
      return {
        id: p.id, slug: p.slug, label: p.label, name: p.name, description: p.description, kind: p.kind, repo: p.repoUrl,
        onchainKey: p.onchainKey,
        dependencies: p.dependencies.map((x) => ({ slug: x.dependsOn.slug, label: x.dependsOn.label, versionRange: x.versionRange })),
        dependents: p.dependents.map((x) => ({ slug: x.project.slug, label: x.project.label })),
        maintainers: p.members.map((m) => ({
          role: m.role,
          name: team ? m.user.displayName : null,
          address: team ? m.user.address : null,
        })),
        commitments: p.commitments.map((c) => ({
          id: c.id, onchainId: c.onchainId, title: c.title, triggerType: c.triggerType, amount: c.amount, parentId: c.parentId,
          source: c.sourceProject?.slug ?? null, displayStatus: displayStatus(c.status, c.deadline, now),
        })),
        events: p.events.map((e) => ({
          id: e.id, type: e.type, version: e.version, title: e.title, source: e.source, status: e.status, txHash: e.txHash,
          createdAt: e.createdAt.toISOString(), matched: e.matchedOnchainIds,
        })),
      };
    }),
  };
});
