// Seeds the three fictional demo projects, their dependency graph and (on the local
// chain only) the clearly labelled demo identities and their project roles.
// When COC_FRESH_CHAIN=1 (a new local chain was deployed) chain-linked rows from the
// previous, now-discarded chain are removed so the database matches the chain.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { getAddress, keccak256, stringToHex } from "viem";
import { PrismaClient, type MemberRole } from "../src/generated/prisma/client";

const webRoot = resolve(import.meta.dirname, "..");
const root = resolve(webRoot, "..");
if (!process.env.DATABASE_URL && existsSync(resolve(root, ".env"))) process.loadEnvFile(resolve(root, ".env"));

const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!dbUrl) throw new Error("DATABASE_URL is required to run prisma/seed.ts");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: dbUrl }) });

const PROJECTS = [
  {
    slug: "library-a", label: "Library A", name: "Keystone Auth", kind: "LIBRARY" as const,
    description: "Shared authentication library providing session handling, token verification and password policies. Used by both downstream applications.",
    repoUrl: "fictional-org/keystone-auth",
  },
  {
    slug: "project-b", label: "Project B", name: "Harbour Market", kind: "APPLICATION" as const,
    description: "E-commerce storefront and checkout. Depends on Library A for customer sign-in and order authorisation.",
    repoUrl: "fictional-org/harbour-market",
  },
  {
    slug: "project-c", label: "Project C", name: "Campus Portal", kind: "APPLICATION" as const,
    description: "University portal for course registration and results. Depends on Library A for student and staff authentication.",
    repoUrl: "fictional-org/campus-portal",
  },
];
const DEPENDENCIES = [
  { project: "project-b", dependsOn: "library-a", versionRange: "^2.3.0" },
  { project: "project-c", dependsOn: "library-a", versionRange: "^2.1.0" },
];

async function main() {
  const relDeploy = process.env.DEPLOYMENT_FILE ?? "deployments/31337.json";
  const deploymentFile = existsSync(resolve(root, relDeploy)) ? resolve(root, relDeploy) : resolve(webRoot, relDeploy);
  const deployment = existsSync(deploymentFile) ? JSON.parse(readFileSync(deploymentFile, "utf8")) : null;

  if (process.env.COC_FRESH_CHAIN === "1") {
    // Order respects foreign keys. Users, projects and memberships are kept.
    await prisma.$transaction([
      prisma.submission.deleteMany(),
      prisma.chainTransaction.deleteMany(),
      prisma.commitment.updateMany({ data: { parentId: null } }),
      prisma.commitment.deleteMany(),
      prisma.repoEvent.deleteMany(),
      prisma.chainEventLog.deleteMany(),
      prisma.activity.deleteMany(),
      prisma.syncState.deleteMany(),
      prisma.demoState.deleteMany(),
      prisma.session.deleteMany(),
    ]);
    console.log("Cleared chain-linked records from the previous local chain.");
  }

  for (const p of PROJECTS) {
    const onchainKey =
      (deployment?.projects?.[p.slug]?.key as string | undefined)?.toLowerCase() ??
      keccak256(stringToHex(`coc:project:${p.slug}`)).toLowerCase();
    await prisma.project.upsert({
      where: { slug: p.slug },
      create: { ...p, onchainKey },
      update: { label: p.label, name: p.name, description: p.description, kind: p.kind, repoUrl: p.repoUrl, onchainKey },
    });
  }
  for (const dep of DEPENDENCIES) {
    const a = await prisma.project.findUniqueOrThrow({ where: { slug: dep.project } });
    const b = await prisma.project.findUniqueOrThrow({ where: { slug: dep.dependsOn } });
    await prisma.projectDependency.upsert({
      where: { projectId_dependsOnId: { projectId: a.id, dependsOnId: b.id } },
      create: { projectId: a.id, dependsOnId: b.id, versionRange: dep.versionRange },
      update: { versionRange: dep.versionRange },
    });
  }

  // Demo identities exist only for the local chain.
  if (deployment?.chainId === 31337 && deployment.personas) {
    const cfg = JSON.parse(readFileSync(resolve(root, "config", "personas.json"), "utf8"));
    const keepIds: string[] = [];
    for (const p of cfg.personas) {
      const address = getAddress(deployment.personas[p.key]);
      const user = await prisma.user.upsert({
        where: { address },
        create: { address, displayName: `${p.name} (demo)`, isDemo: true, isAdmin: !!p.admin },
        update: { displayName: `${p.name} (demo)`, isDemo: true, isAdmin: !!p.admin },
      });
      keepIds.push(user.id);
      await prisma.projectMember.deleteMany({ where: { userId: user.id } });
      for (const m of p.memberships) {
        const project = await prisma.project.findUniqueOrThrow({ where: { slug: m.project } });
        for (const role of m.roles as MemberRole[]) {
          await prisma.projectMember.create({ data: { projectId: project.id, userId: user.id, role } });
        }
      }
    }
    // Demo users from an older mnemonic no longer match any key: remove their roles.
    await prisma.projectMember.deleteMany({ where: { user: { isDemo: true, id: { notIn: keepIds } } } });
    console.log(`Seeded ${cfg.personas.length} labelled demo identities.`);
  } else {
    // Public networks: the on-chain owner of each project gets the OWNER and MAINTAINER
    // roles. Additional owners/maintainers can come from SEED_OWNERS and SEED_MAINTAINERS
    // ("project-b:0xabc...,project-c:0xdef..."), enabling DB-backed permissions before contracts deploy.
    const grants: { slug: string; address: string; roles: MemberRole[] }[] = [];
    if (deployment?.projects) {
      for (const [slug, info] of Object.entries(deployment.projects as Record<string, { owner?: string }>)) {
        if (info.owner) grants.push({ slug, address: info.owner, roles: ["OWNER", "MAINTAINER"] as MemberRole[] });
      }
    }
    for (const entry of (process.env.SEED_OWNERS ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
      const [slug, address] = entry.split(":");
      if (!slug || !/^0x[0-9a-fA-F]{40}$/.test(address ?? "")) throw new Error(`Invalid SEED_OWNERS entry: ${entry}`);
      grants.push({ slug, address, roles: ["OWNER", "MAINTAINER"] as MemberRole[] });
    }
    for (const entry of (process.env.SEED_MAINTAINERS ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
      const [slug, address] = entry.split(":");
      if (!slug || !/^0x[0-9a-fA-F]{40}$/.test(address ?? "")) throw new Error(`Invalid SEED_MAINTAINERS entry: ${entry}`);
      grants.push({ slug, address, roles: ["MAINTAINER"] as MemberRole[] });
    }
    for (const g of grants) {
      const project = await prisma.project.findUnique({ where: { slug: g.slug } });
      if (!project) throw new Error(`Unknown project in deployment or SEED_MAINTAINERS: ${g.slug}`);
      const address = getAddress(g.address);
      const user = await prisma.user.upsert({ where: { address }, create: { address }, update: {} });
      for (const role of g.roles) {
        await prisma.projectMember.upsert({
          where: { projectId_userId_role: { projectId: project.id, userId: user.id, role } },
          create: { projectId: project.id, userId: user.id, role },
          update: {},
        });
      }
    }
    if (grants.length > 0) console.log(`Granted ${grants.length} project role assignment(s).`);
  }
  console.log("Seeded 3 projects and their dependency graph.");
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
