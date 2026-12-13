import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
} from "drizzle-orm";
import * as v from "valibot";

import type { Db } from "#/db";
import {
  member,
  organization,
  organizationTemplate,
  project,
} from "#/db/schema";
import { mebibyte } from "#/features/billing/plans";
import { mapLimit } from "#/lib/map-limit";
import { isOrgAdmin } from "#/lib/auth/organization-roles";
import {
  lockManagedProject,
  type ProjectTransaction,
} from "#/features/projects/access";
import { maxProjectFiles, sourcePathSchema } from "#/features/projects/path-policy";
import { assertProjectSourcePaths, projectPaths } from "#/features/projects/paths";
import { createProjectFromFiles } from "#/features/projects/project-import.server";
import { encodeSource, sourceContentSchema } from "#/lib/storage";
import {
  checkSourceFileSize,
  readSavedSource,
  sourceBytesInFlight,
  sourceConcurrency,
  type SourceBucket,
} from "#/lib/storage/server";

import {
  type TemplateAddress,
  type TemplateDraft,
  type TemplateVisibility,
  type UseHostedTemplate,
  templateSlug,
} from "./hosted";

const templateKey = (id: string) => `templates/${id}/sources.json`;

const filesSchema = v.pipe(
  v.array(
    v.object({
      path: sourcePathSchema,
      kind: v.picklist(["text", "binary"]),
      content: sourceContentSchema,
    }),
  ),
  v.minLength(1),
  v.maxLength(maxProjectFiles),
);

const publicFields = {
  id: organizationTemplate.id,
  title: organizationTemplate.title,
  titleSlug: organizationTemplate.slug,
  description: organizationTemplate.description,
  license: organizationTemplate.license,
  paths: organizationTemplate.paths,
  organizationName: organization.name,
  orgSlug: organization.slug,
};

export async function publishedTemplate(
  db: Db,
  { orgSlug, titleSlug }: TemplateAddress,
) {
  const [template] = await db
    .select(publicFields)
    .from(organizationTemplate)
    .innerJoin(
      organization,
      eq(organization.id, organizationTemplate.organizationId),
    )
    .where(
      and(
        eq(organization.slug, orgSlug),
        eq(organizationTemplate.slug, titleSlug),
        eq(organizationTemplate.state, "published"),
      ),
    );
  return template ?? null;
}

async function lockTemplateManager(
  tx: ProjectTransaction,
  userId: string,
  organizationId: string,
) {
  const [membership] = await tx
    .select({ role: member.role })
    .from(member)
    .where(
      and(eq(member.userId, userId), eq(member.organizationId, organizationId)),
    )
    .for("share");
  if (!membership || !isOrgAdmin(membership.role))
    throw new Error(
      "Only organization owners and admins can manage templates.",
    );
}

export async function organizationTemplates(
  db: Db,
  userId: string,
  organizationId: string,
) {
  return db.transaction(async (tx) => {
    await lockTemplateManager(tx, userId, organizationId);
    const [org] = await tx
      .select({ slug: organization.slug })
      .from(organization)
      .where(eq(organization.id, organizationId));
    if (!org) throw new Error("Organization not found");
    const projects = await tx
      .select({ id: project.id, name: project.name })
      .from(project)
      .where(
        and(
          eq(project.organizationId, organizationId),
          isNull(project.deletedAt),
        ),
      )
      .orderBy(asc(project.name));
    const templates = await tx
      .select({
        id: organizationTemplate.id,
        title: organizationTemplate.title,
        titleSlug: organizationTemplate.slug,
        state: organizationTemplate.state,
        license: organizationTemplate.license,
      })
      .from(organizationTemplate)
      .where(
        and(
          eq(organizationTemplate.organizationId, organizationId),
          ne(organizationTemplate.state, "preparing"),
        ),
      )
      .orderBy(desc(organizationTemplate.createdAt));
    return { orgSlug: org.slug, projects, templates };
  });
}

export async function saveTemplateDraft({
  db,
  bucket,
  userId,
  data,
}: {
  db: Db;
  bucket: SourceBucket;
  userId: string;
  data: TemplateDraft;
}) {
  const { organizationId, projectId, title, description, license } = data;
  const slug = templateSlug(title);
  async function lockSource(tx: ProjectTransaction) {
    const source = await lockManagedProject(
      tx,
      projectId,
      userId,
      "Only organization owners and admins can use this project.",
    );
    if (source.organizationId !== organizationId)
      throw new Error("Choose a project owned by this organization.");
  }

  const id = crypto.randomUUID();
  const sources = await db.transaction(async (tx) => {
    await lockSource(tx);
    const nodes = await tx.query.projectNode.findMany({
      where: { projectId, deletedAt: { isNull: true } },
    });
    assertProjectSourcePaths(nodes);
    const paths = projectPaths(nodes);
    const sources = nodes.flatMap((node) =>
      node.kind === "folder"
        ? []
        : [{ ...node, kind: node.kind, path: paths.get(node.id)! }],
    );
    if (!sources.length || sources.length > maxProjectFiles)
      throw new Error(
        `A template needs between 1 and ${maxProjectFiles} saved files.`,
      );
    let total = 0n;
    for (const source of sources) {
      checkSourceFileSize("free", source.sizeBytes);
      total += source.sizeBytes;
    }
    if (total > BigInt(10 * mebibyte))
      throw new Error("Template files must total 10 MiB or less.");

    const [reserved] = await tx
      .insert(organizationTemplate)
      .values({
        id,
        organizationId,
        slug,
        title,
        description,
        license,
        paths: [...paths.values()].sort(),
        state: "preparing",
      })
      .onConflictDoNothing({
        target: [
          organizationTemplate.organizationId,
          organizationTemplate.slug,
        ],
      })
      .returning({ id: organizationTemplate.id });
    if (!reserved)
      throw new Error(
        "This organization already has a template with that URL.",
      );
    return sources;
  });

  const preparing = and(
    eq(organizationTemplate.id, id),
    eq(organizationTemplate.organizationId, organizationId),
    eq(organizationTemplate.state, "preparing"),
  );
  try {
    const files = await mapLimit(
      sources,
      sourceConcurrency,
      async ({ path, kind, objectKey, sizeBytes }) => {
        const { bytes } = await readSavedSource(
          bucket,
          objectKey,
          Number(sizeBytes),
        );
        return { path, kind, content: encodeSource(bytes) };
      },
      {
        maxBytes: sourceBytesInFlight,
        size: ({ sizeBytes }) => Number(sizeBytes),
      },
    );
    await bucket.put(templateKey(id), JSON.stringify(files));
    await db.transaction(async (tx) => {
      await lockSource(tx);
      const [saved] = await tx
        .update(organizationTemplate)
        .set({ state: "draft" })
        .where(preparing)
        .returning({ id: organizationTemplate.id });
      if (!saved) throw new Error("The draft could not be saved. Try again.");
    });
  } catch (error) {
    // Only retire a preparing row. The transaction may have committed before
    // the connection dropped, in which case the finished draft still needs its files.
    await db
      .update(organizationTemplate)
      .set({ organizationId: null })
      .where(preparing)
      .catch((cause: unknown) => {
        console.error("Failed to retire unsaved template sources", {
          id,
          cause,
        });
      });
    throw error;
  }
}

export async function changeTemplateVisibility(
  db: Db,
  userId: string,
  data: TemplateVisibility,
) {
  await db.transaction(async (tx) => {
    await lockTemplateManager(tx, userId, data.organizationId);
    const [changed] = await tx
      .update(organizationTemplate)
      .set(
        data.action === "publish"
          ? { state: "published" }
          : data.action === "discard"
            ? { organizationId: null }
            : { state: "draft" },
      )
      .where(
        and(
          eq(organizationTemplate.id, data.templateId),
          eq(organizationTemplate.organizationId, data.organizationId),
          data.action === "discard"
            ? eq(organizationTemplate.state, "draft")
            : ne(organizationTemplate.state, "preparing"),
        ),
      )
      .returning({ id: organizationTemplate.id });
    if (!changed) throw new Error("Template not found or no longer a draft.");
  });
}

export async function createFromHostedTemplate({
  db,
  bucket,
  userId,
  data,
}: {
  db: Db;
  bucket: SourceBucket;
  userId: string;
  data: UseHostedTemplate;
}) {
  const template = await publishedTemplate(db, data);
  if (!template) throw new Error("This template is unavailable.");
  const source = await bucket.get(templateKey(template.id));
  if (!source) throw new Error("This template's files are unavailable.");
  return createProjectFromFiles({
    db,
    bucket,
    owner: { ownerId: userId },
    name: data.name,
    files: v.parse(filesSchema, await source.json()),
  });
}

export async function collectDiscardedTemplates(
  db: Db,
  bucket: Pick<SourceBucket, "delete">,
) {
  const stale = lt(
    organizationTemplate.createdAt,
    new Date(Date.now() - 60 * 60_000),
  );
  await db
    .update(organizationTemplate)
    .set({ organizationId: null })
    .where(
      and(
        isNotNull(organizationTemplate.organizationId),
        eq(organizationTemplate.state, "preparing"),
        stale,
      ),
    );
  const discarded = await db
    .select({ id: organizationTemplate.id })
    .from(organizationTemplate)
    .where(
      and(
        isNull(organizationTemplate.organizationId),
        or(ne(organizationTemplate.state, "preparing"), stale),
      ),
    )
    .limit(1000);
  if (!discarded.length) return;
  await bucket.delete(discarded.map(({ id }) => templateKey(id)));
  await db.delete(organizationTemplate).where(
    and(
      isNull(organizationTemplate.organizationId),
      inArray(
        organizationTemplate.id,
        discarded.map(({ id }) => id),
      ),
    ),
  );
}
