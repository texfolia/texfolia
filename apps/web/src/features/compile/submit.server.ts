import type { Db } from "~/db";
import { buildsFor } from "~/features/builds/client";
import { lockProject } from "~/features/projects/access";
import type { RequestPrincipal } from "~/lib/auth/request-principal.server";

/**
 * Builds the saved project for the assistant or an MCP client. The editor
 * compiles through its collaboration room, which saves first; both reach
 * `ProjectBuilds.compile`.
 */
export async function submitCompile({
  db,
  projectId,
  principal,
  mainFile,
}: {
  db: Db;
  projectId: string;
  principal: RequestPrincipal;
  mainFile: string;
}) {
  // Share-link guests read builds but never start them.
  if (principal.share) throw new Error("Project not found");
  await lockProject({
    tx: db,
    projectId,
    userId: principal.userId,
    access: "write",
    lock: "none",
  });
  const id = crypto.randomUUID();
  const result = await (
    await buildsFor(projectId)
  ).compile(projectId, {
    id,
    userId: principal.userId,
    builtBy: principal.name,
    mainFile,
  });
  if (!result.ok) throw new Error(`Compile submission failed: ${result.error}`);
  const statusUrl = `/api/compile/${projectId}?job=${id}`;
  return { id, revision: result.revision, status: "queued", statusUrl };
}
