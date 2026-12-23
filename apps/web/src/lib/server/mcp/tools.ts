import { toolDefinition } from "@tanstack/ai";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import { getCompileArtifact } from "#lib/server/compile.ts";
import { user } from "#lib/server/db/schema.ts";
import {
  listUserOrganizations,
  resolveUserOrganization,
} from "#lib/server/organizations.ts";
import {
  listUserProjects,
  resolveProjectAccess,
} from "#lib/server/projects/access.ts";
import { createProjectWithFiles } from "#lib/server/projects/lifecycle.ts";
import { projectTools } from "#lib/server/projects/tools.ts";
import type { Services } from "#lib/server/services.ts";

const text = v.pipe(v.string(), v.regex(/\S/));
const artifact = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  jobId: v.pipe(v.string(), v.uuid()),
});

/** The project tools an agent has, and the ones that reach across projects. */
export async function remoteProjectTools(
  services: Services,
  userId: string,
  canWriteScope: boolean,
) {
  const { db, s3 } = services;
  const [actor] = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, userId));
  if (!actor) throw new Error("User account no longer exists.");

  const readArtifact = async (
    { projectId, jobId }: v.InferOutput<typeof artifact>,
    kind: "pdf" | "synctex",
    mimeType: string,
  ) => {
    if (!(await resolveProjectAccess(db, projectId, userId)))
      throw new Error("Project not found.");
    const object = await getCompileArtifact(db, s3, projectId, jobId, kind);
    if (!object)
      throw new Error(
        "This build has no output. Only the latest successful build is kept.",
      );
    return {
      content: [
        {
          type: "resource" as const,
          resource: {
            uri: `texfolia://projects/${projectId}/builds/${jobId}/output.${kind}`,
            mimeType,
            blob: await object.transformToString("base64"),
          },
        },
      ],
    };
  };

  const createProject = toolDefinition({
    name: "create_project",
    description: "Create a new LaTeX project from files.",
    inputSchema: toStandardJsonSchema(
      v.object({
        name: v.pipe(text, v.maxLength(160)),
        organizationId: v.optional(text),
        files: v.optional(
          v.array(v.object({ path: text, content: v.string() })),
        ),
      }),
    ),
  }).server(async ({ name, organizationId, files }) => {
    const { success } = await env.MCP_PROJECT_CREATES.limit({ key: userId });
    if (!success) throw new Error("Project creation rate limit exceeded.");
    const organization = await resolveUserOrganization(
      db,
      userId,
      organizationId,
    );
    if (!organization)
      throw new Error("You do not belong to the requested organization.");
    const starting = files?.length
      ? files
      : [{ path: "main.tex", content: "" }];
    const created = await createProjectWithFiles(db, s3, {
      organizationId: organization.id,
      name,
      files: starting,
    });
    return {
      projectId: created.id,
      organizationId: created.organizationId,
      name: created.name,
      files: starting.map(({ path }) => path),
    };
  });

  return [
    ...projectTools({
      services,
      actor: { ...actor, agent: false },
      decide: () => (canWriteScope ? "allow" : "deny"),
      beforeBuild: async () => {
        const { success } = await env.MCP_COMPILES.limit({ key: userId });
        if (!success) throw new Error("Compile rate limit exceeded.");
      },
    }),
    toolDefinition({
      name: "list_projects",
      description:
        "List the Texfolia projects you can open, most recently updated first.",
      inputSchema: toStandardJsonSchema(v.object({})),
    }).server(async () => ({ projects: await listUserProjects(db, userId) })),
    toolDefinition({
      name: "list_organizations",
      description: "List the organizations you belong to.",
      inputSchema: toStandardJsonSchema(v.object({})),
    }).server(async () => ({
      organizations: await listUserOrganizations(db, userId),
    })),
    ...(canWriteScope ? [createProject] : []),
    toolDefinition({
      name: "get_pdf",
      description: "Download the PDF of the latest successful build.",
      inputSchema: toStandardJsonSchema(artifact),
    }).server((input) => readArtifact(input, "pdf", "application/pdf")),
    toolDefinition({
      name: "get_synctex",
      description: "Download the SyncTeX data of the latest successful build.",
      inputSchema: toStandardJsonSchema(artifact),
    }).server((input) =>
      readArtifact(input, "synctex", "application/octet-stream"),
    ),
  ];
}
