import { eq } from "drizzle-orm";
import * as v from "valibot";

import { collectGitObjects } from "~/data/git-links.server";
import { createDb } from "~/db";
import { user as userTable } from "~/db/schema";
import { gitActionSchema } from "~/lib/git/schema";

import { createAuth } from "../../src/lib/auth/auth";
import { handlers as collaborationHandlers } from "../../src/server/collaboration/socket-http.server";
import { afterNow, collectProjectSources } from "../collection";

export { ProjectCollaboration } from "../../src/server/collaboration/room";

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    const db = createDb(env.HYPERDRIVE.connectionString);
    try {
      if (url.pathname.startsWith("/api/collaboration/")) {
        const [, , , projectId = ""] = url.pathname.split("/");
        return await collaborationHandlers.GET({
          request,
          context: { db, auth: createAuth(db) },
          params: { projectId },
        });
      }
      if (url.pathname === "/collect") {
        await collectProjectSources({
          db,
          bucket: env.SOURCES,
          collaboration: env.COLLABORATION,
        });
        await collectGitObjects({
          db,
          bucket: env.SOURCES,
          uploadedBefore: afterNow(),
        });
        return Response.json({ ok: true });
      }
      const data = v.parse(
        v.object({
          projectId: v.pipe(v.string(), v.uuid()),
          userId: v.string(),
          action: gitActionSchema,
        }),
        await request.json(),
      );
      const [user] = await db
        .select()
        .from(userTable)
        .where(eq(userTable.id, data.userId));
      if (!user) throw new Error("Missing fixture user");
      const result = await env.COLLABORATION.getByName(
        data.projectId,
      ).gitAction({
        projectId: data.projectId,
        user: { id: user.id, name: user.name, email: user.email },
        action: data.action,
      });
      return Response.json({ status: result.status, diff: result.diff });
    } catch (error) {
      return Response.json(
        { error: error instanceof Error ? error.message : "Git failed" },
        { status: 400 },
      );
    } finally {
      await db.$client.end();
    }
  },
};
