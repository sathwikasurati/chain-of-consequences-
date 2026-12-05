import { route } from "@/lib/server/http";
import { prisma } from "@/lib/server/db";
import { processRepoEvent } from "@/lib/server/eventAdapter";
import { requireProjectRole } from "@/lib/server/authz";
import { notFound } from "@/lib/server/errors";
import { publishEventSchema } from "@/lib/shared/schemas";

export const GET = route({ auth: "optional" }, async () => {
  const events = await prisma.repoEvent.findMany({ include: { project: true }, orderBy: { createdAt: "desc" }, take: 50 });
  return {
    events: events.map((e) => ({
      id: e.id, project: e.project.label, type: e.type, version: e.version, title: e.title, advisoryId: e.advisoryId,
      source: e.source, status: e.status, txHash: e.txHash, matched: e.matchedOnchainIds, error: e.error, createdAt: e.createdAt.toISOString(),
    })),
  };
});

/**
 * Publishes a SIMULATED repository release for a project the caller maintains.
 * The authorised event adapter then submits it on-chain with its own service key.
 */
export const POST = route({ auth: "required", limit: "event", body: publishEventSchema }, async ({ body, session }) => {
  const project = await prisma.project.findUnique({ where: { slug: body.projectSlug } });
  if (!project) throw notFound("Project");
  if (!session!.user.isAdmin) {
    requireProjectRole(session!.user, project.id, ["OWNER", "MAINTAINER"], "Only maintainers of this project can publish its release events.");
  }
  const result = await processRepoEvent({ ...body, source: "SIMULATED", createdById: session!.user.id });
  return {
    replayed: result.replayed,
    event: { id: result.event.id, status: result.event.status, txHash: result.event.txHash, matched: result.event.matchedOnchainIds, eventKey: result.event.eventKey },
    tx: "tx" in result ? result.tx : null,
  };
});
