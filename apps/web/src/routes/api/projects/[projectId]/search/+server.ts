import { error, json } from "@sveltejs/kit";
import { and, eq, isNull } from "drizzle-orm";

import { projectNode } from "#lib/server/db/schema.ts";
import {
  buildNodePaths,
  readNodeText,
  resolveProjectAccess,
} from "#lib/server/projects.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, url, locals, cookies }) => {
  const access = await resolveProjectAccess(
    locals.db,
    params.projectId,
    locals.user?.id ?? null,
    cookies.get("texfolia_share"),
  );
  if (!access) throw error(404, "Project not found");

  const q = url.searchParams.get("q")?.trim().toLowerCase();
  if (!q || q.length < 2) return json({ matches: [] });

  const raw = await locals.db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.projectId, params.projectId),
        isNull(projectNode.deletedAt),
      ),
    );
  const textNodes = buildNodePaths(raw).filter((n) => n.kind === "text");

  const matches: {
    nodeId: string;
    path: string;
    line: number;
    preview: string;
  }[] = [];
  for (const node of textNodes) {
    const content = await readNodeText(locals.sources, node.objectKey);
    const lines = content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]!.toLowerCase().includes(q)) {
        matches.push({
          nodeId: node.id,
          path: node.path,
          line: i + 1,
          preview: lines[i]!.trim().slice(0, 140),
        });
        if (matches.length >= 100) return json({ matches });
      }
    }
  }

  return json({ matches });
};
