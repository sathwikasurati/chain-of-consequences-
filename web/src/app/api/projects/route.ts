import { route } from "@/lib/server/http";
import { env } from "@/lib/server/env";
import { prisma } from "@/lib/server/db";
import { syncChain } from "@/lib/server/indexer";
import { getDeployment } from "@/lib/server/chain";
import { displayStatus } from "@/lib/shared/domain";
import { hasProjectRole } from "@/lib/server/authz";

const SHOWCASE_PROJECTS = [
  {
    id: "showcase-library-a",
    slug: "library-a",
    label: "Library A",
    name: "Keystone Auth",
    description: "Shared authentication library providing session handling, token verification and password policies. Used by both downstream applications.",
    kind: "LIBRARY",
    repo: "fictional-org/keystone-auth",
    onchainKey: "0x0000000000000000000000000000000000000000000000000000000000000001",
    dependencies: [],
    dependents: [
      { slug: "project-b", label: "Project B" },
      { slug: "project-c", label: "Project C" },
    ],
    maintainers: [],
    commitments: [],
    events: [],
  },
  {
    id: "showcase-project-b",
    slug: "project-b",
    label: "Project B",
    name: "Harbour Market",
    description: "E-commerce storefront and checkout. Depends on Library A for customer sign-in and order authorisation.",
    kind: "APPLICATION",
    repo: "fictional-org/harbour-market",
    onchainKey: "0x0000000000000000000000000000000000000000000000000000000000000002",
    dependencies: [{ slug: "library-a", label: "Library A", versionRange: "^2.3.0" }],
    dependents: [],
    maintainers: [],
    commitments: [],
    events: [],
  },
  {
    id: "showcase-project-c",
    slug: "project-c",
    label: "Project C",
    name: "Campus Portal",
    description: "University portal for course registration and results. Depends on Library A for student and staff authentication.",
    kind: "APPLICATION",
    repo: "fictional-org/campus-portal",
    onchainKey: "0x0000000000000000000000000000000000000000000000000000000000000003",
    dependencies: [{ slug: "library-a", label: "Library A", versionRange: "^2.1.0" }],
    dependents: [],
    maintainers: [],
    commitments: [],
    events: [],
  },
];

export const GET = route({ auth: "optional" }, async ({ session }) => {
  if (env().showcaseMode) {
    return { projects: SHOWCASE_PROJECTS, showcaseMode: true };
  }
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
