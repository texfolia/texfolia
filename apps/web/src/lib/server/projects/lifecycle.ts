import { CopyObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";

import { RequestError } from "#lib/request-error.ts";
import { lockOrganizationWallet } from "#lib/server/billing/ledger.ts";
import { accountForStorage } from "#lib/server/billing/storage.ts";
import { announce, checkpointDrafts } from "#lib/server/collaboration.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import {
  project,
  projectNode,
  projectTag,
  tag,
} from "#lib/server/db/schema.ts";
import {
  canManage,
  requireProjectAccess,
} from "#lib/server/projects/access.ts";
import {
  discardProject,
  expectUploads,
  keepUploads,
  projectPrefix,
  withProjectObjects,
} from "#lib/server/projects/garbage.ts";
import { accessChanged } from "#lib/server/projects/membership.ts";
import { refuseTakenName } from "#lib/server/projects/names.ts";
import {
  eachStored,
  insertNodes,
  listProjectNodes,
  prepareFiles,
  type ProjectFile,
  uploadObjects,
} from "#lib/server/projects/tree.ts";

export const STARTER_TEMPLATES: Record<
  string,
  { label: string; description: string; files: ProjectFile[] }
> = {
  blank: {
    label: "Blank article",
    description: "Clean LaTeX article ready to write.",
    files: [
      {
        path: "main.tex",
        content: `\\documentclass[11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb}
\\usepackage[margin=1in]{geometry}

\\title{Untitled Document}
\\author{}
\\date{\\today}

\\begin{document}
\\maketitle

\\section{Introduction}
Start writing your document here.

\\end{document}
`,
      },
    ],
  },
  paper: {
    label: "Research paper",
    description: "Structured academic paper with bibliography and sections.",
    files: [
      {
        path: "main.tex",
        content: `\\documentclass[11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amssymb,graphicx}
\\usepackage[margin=1in]{geometry}
\\usepackage{hyperref}

\\title{A Study on Structured Typesetting}
\\author{Author Name}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
A concise summary of the paper's motivation, methods, and key results.
\\end{abstract}

\\input{sections/intro}

\\bibliographystyle{plain}
\\bibliography{references}
\\end{document}
`,
      },
      {
        path: "sections/intro.tex",
        content: `\\section{Introduction}
LaTeX excels at mathematical notation such as Euler's identity:
\\begin{equation}
  e^{i\\pi} + 1 = 0
\\end{equation}
See~\\cite{knuth1984} for the foundations of \\TeX.
`,
      },
      {
        path: "references.bib",
        content: `@book{knuth1984,
  author    = {Donald E. Knuth},
  title     = {The {\\TeX}book},
  publisher = {Addison-Wesley},
  year      = {1984}
}
`,
      },
    ],
  },
  beamer: {
    label: "Beamer presentation",
    description: "Clean slide deck using Beamer.",
    files: [
      {
        path: "main.tex",
        content: `\\documentclass{beamer}
\\usetheme{default}

\\title{Presentation Title}
\\author{Speaker Name}
\\date{\\today}

\\begin{document}
\\frame{\\titlepage}

\\begin{frame}{Agenda}
  \\begin{itemize}
    \\item Motivation
    \\item Architecture
    \\item Results
  \\end{itemize}
\\end{frame}
\\end{document}
`,
      },
    ],
  },
};

/** Inserts a project whose files are uploaded already. */
function insertProject(
  db: Db,
  opts: {
    id: string;
    organizationId: string;
    name: (tx: Transaction) => string | Promise<string>;
    nodes: Parameters<typeof insertNodes>[2];
  },
) {
  const { id, organizationId, nodes } = opts;
  return db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, organizationId);
    await keepUploads(tx, id, [projectPrefix(id)]);
    const [created] = await tx
      .insert(project)
      .values({ id, organizationId, name: await opts.name(tx) })
      .returning()
      .catch(refuseTakenName);
    await insertNodes(tx, created!, nodes);
    return created!;
  });
}

export async function createProjectWithFiles(
  db: Db,
  sources: S3Client,
  opts: { organizationId: string; name: string; files: ProjectFile[] },
) {
  const id = crypto.randomUUID();
  const { organizationId, name } = opts;
  const { nodes, objects } = await prepareFiles(id, opts.files);
  await expectUploads(db, {
    organizationId,
    projectId: id,
    keys: [projectPrefix(id)],
  });
  await uploadObjects(sources, objects);
  return insertProject(db, {
    id,
    organizationId,
    name: () => name.trim(),
    nodes,
  });
}

async function freeCopyName(
  tx: Transaction,
  organizationId: string,
  original: string,
) {
  const rows = await tx
    .select({ name: project.name })
    .from(project)
    .where(
      and(
        eq(project.organizationId, organizationId),
        isNull(project.deletedAt),
        sql`starts_with(${project.name}, ${`${original} (Copy`})`,
      ),
    );
  const taken = new Set(rows.map(({ name }) => name));
  let name = `${original} (Copy)`;
  for (let copy = 2; taken.has(name); copy++)
    name = `${original} (Copy ${copy})`;
  return name;
}

export async function duplicateProject(
  db: Db,
  sources: S3Client,
  sourceProjectId: string,
  userId: string,
  organizationId: string,
) {
  const access = await requireProjectAccess(db, sourceProjectId, { userId });
  await checkpointDrafts(db, sourceProjectId);

  const id = crypto.randomUUID();
  const copied = (key: string) => key.replace(sourceProjectId, id);
  await expectUploads(db, {
    organizationId,
    projectId: id,
    keys: [projectPrefix(id)],
  });
  const nodes = await withProjectObjects(db, sourceProjectId, async (tx) => {
    const originals = await listProjectNodes(tx, sourceProjectId);
    const { env } = await import("cloudflare:workers");
    const Bucket = env.SOURCES_BUCKET;
    await eachStored(
      new Set(originals.flatMap(({ objectKey }) => objectKey ?? [])),
      (key) =>
        sources.send(
          new CopyObjectCommand({
            Bucket,
            CopySource: `${Bucket}/${key}`,
            Key: copied(key),
          }),
        ),
    );
    return originals.map(({ path, kind, objectKey, sizeBytes }) => ({
      path,
      kind,
      objectKey: objectKey && copied(objectKey),
      sizeBytes,
    }));
  });
  return insertProject(db, {
    id,
    organizationId,
    name: (tx) => freeCopyName(tx, organizationId, access.project.name),
    nodes,
  });
}

export async function renameProject(
  db: Db,
  projectId: string,
  userId: string,
  name: string,
) {
  await requireProjectAccess(db, projectId, { userId }, canManage);
  await db
    .update(project)
    .set({ name, updatedAt: new Date() })
    .where(eq(project.id, projectId))
    .catch(refuseTakenName);
  await announce(projectId, "project-changed");
}

async function projectStorageBytes(db: Db | Transaction, projectId: string) {
  const [row] = await db
    .select({
      bytes: sql<string>`coalesce(sum(${projectNode.sizeBytes}), 0)`,
    })
    .from(projectNode)
    .where(
      and(eq(projectNode.projectId, projectId), isNull(projectNode.deletedAt)),
    );
  return BigInt(row?.bytes ?? 0);
}

export async function trashProject(db: Db, projectId: string, userId: string) {
  const {
    project: { organizationId },
  } = await requireProjectAccess(db, projectId, { userId }, canManage);
  await db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, organizationId);
    const [updated] = await tx
      .update(project)
      .set({ deletedAt: new Date() })
      .where(and(eq(project.id, projectId), isNull(project.deletedAt)))
      .returning({ id: project.id });
    if (updated) await accountForStorage(tx, organizationId);
  });
  await accessChanged(db, [projectId]);
}

export async function restoreProject(
  db: Db,
  projectId: string,
  userId: string,
) {
  const {
    project: { organizationId },
  } = await requireProjectAccess(db, projectId, { userId }, canManage, {
    includeDeleted: true,
  });
  await db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, organizationId);
    const [stored] = await tx
      .select({ deletedAt: project.deletedAt })
      .from(project)
      .where(eq(project.id, projectId));
    if (!stored) throw new RequestError(404, "Project not found");
    if (!stored.deletedAt) return;

    await accountForStorage(
      tx,
      organizationId,
      await projectStorageBytes(tx, projectId),
    );
    await tx
      .update(project)
      .set({ deletedAt: null, updatedAt: new Date() })
      .where(eq(project.id, projectId))
      .catch(refuseTakenName);
  });
}

export async function permanentlyDeleteProject(
  db: Db,
  projectId: string,
  userId: string,
) {
  const {
    project: { organizationId },
  } = await requireProjectAccess(db, projectId, { userId }, canManage, {
    includeDeleted: true,
  });
  await db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, organizationId);
    await discardProject(tx, { organizationId, projectId });
    await tx.delete(project).where(eq(project.id, projectId));
    await accountForStorage(tx, organizationId);
  });
}

export async function setProjectTags(
  db: Db,
  projectId: string,
  userId: string,
  rawNames: string[],
) {
  await requireProjectAccess(db, projectId, { userId });
  const names = Array.from(
    new Set(rawNames.map((n) => n.trim()).filter(Boolean)),
  ).slice(0, 20);

  await db.transaction(async (tx) => {
    if (names.length)
      await tx
        .insert(tag)
        .values(names.map((name) => ({ userId, name })))
        .onConflictDoNothing();
    const dropped = tx
      .select({ id: tag.id })
      .from(tag)
      .where(and(eq(tag.userId, userId), notInArray(tag.name, names)));
    await tx
      .delete(projectTag)
      .where(
        and(
          eq(projectTag.projectId, projectId),
          inArray(projectTag.tagId, dropped),
        ),
      );
    await tx
      .insert(projectTag)
      .select(
        tx
          .select({
            projectId: sql`${projectId}::uuid`.as("project_id"),
            tagId: tag.id,
          })
          .from(tag)
          .where(and(eq(tag.userId, userId), inArray(tag.name, names))),
      )
      .onConflictDoNothing();
  });
}
