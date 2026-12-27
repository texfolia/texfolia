import type { S3Client } from "@aws-sdk/client-s3";
import { type CompileEngineName, CONFIG_FILENAME } from "@texfolia/latex";
import { and, eq, isNull, sql } from "drizzle-orm";

import { RequestError } from "#lib/request-error.ts";
import { lockOrganizationWallet } from "#lib/server/billing/ledger.ts";
import { accountForStorage } from "#lib/server/billing/storage.ts";
import { checkpointDrafts } from "#lib/server/collaboration.ts";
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
  withProjectObjects,
} from "#lib/server/projects/garbage.ts";
import { accessChanged } from "#lib/server/projects/membership.ts";
import { refuseTakenName } from "#lib/server/projects/names.ts";
import {
  ensureFolderPath,
  listProjectNodes,
  readNodeBytes,
  readNodeText,
  writeProjectFileByPath,
} from "#lib/server/projects/tree.ts";

export type StarterFile =
  | {
      path: string;
      content: string | Uint8Array;
      kind?: "text" | "binary";
      contentType?: string;
    }
  | { path: string; kind: "folder" };

export const STARTER_TEMPLATES: Record<
  string,
  { label: string; description: string; files: StarterFile[] }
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

export async function createProjectWithFiles(
  db: Db,
  sources: S3Client,
  opts: {
    organizationId: string;
    name: string;
    files: StarterFile[];
    engine?: CompileEngineName;
    mainFile?: string;
    gitUrl?: string;
    gitObjectKey?: string;
    gitBranch?: string;
  },
) {
  const id = crypto.randomUUID();
  const creation = db.transaction(async (tx) => {
    await lockOrganizationWallet(tx, opts.organizationId);
    const [created] = await tx
      .insert(project)
      .values({
        id,
        organizationId: opts.organizationId,
        name: opts.name.trim() || "Untitled Project",
        gitUrl: opts.gitUrl ?? null,
        gitObjectKey: opts.gitObjectKey ?? null,
        gitBranch: opts.gitBranch ?? null,
      })
      .returning()
      .catch(refuseTakenName);

    const hasToml = opts.files.some(
      (f) => f.path.replace(/^\/+/, "") === CONFIG_FILENAME,
    );

    for (const file of opts.files) {
      if (file.kind === "folder") {
        await ensureFolderPath(tx, created.id, file.path);
        continue;
      }
      const { path, content, kind, contentType } = file;
      await writeProjectFileByPath(tx, sources, created.id, path, content, {
        kind,
        contentType,
      }).catch((error: unknown) => {
        if (!(error instanceof RequestError)) throw error;
        throw new RequestError(error.status, `${path}: ${error.message}`);
      });
    }

    if (!hasToml && (opts.engine || opts.mainFile)) {
      const lines = ["[compile]"];
      if (opts.mainFile) lines.push(`main = ${JSON.stringify(opts.mainFile)}`);
      if (opts.engine) lines.push(`engine = ${JSON.stringify(opts.engine)}`);
      await writeProjectFileByPath(
        tx,
        sources,
        created.id,
        CONFIG_FILENAME,
        `${lines.join("\n")}\n`,
      );
    }

    return created;
  });
  try {
    return await creation;
  } catch (error) {
    // Files that were uploaded before the failure belong to no project.
    await discardProject(db, {
      organizationId: opts.organizationId,
      projectId: id,
    });
    throw error;
  }
}

async function freeCopyName(db: Db, organizationId: string, original: string) {
  const rows = await db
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
  targetOrganizationId: string,
) {
  const access = await requireProjectAccess(db, sourceProjectId, { userId });
  await checkpointDrafts(db, sourceProjectId);
  const files = await withProjectObjects(db, sourceProjectId, async (tx) => {
    const nodes = await listProjectNodes(tx, sourceProjectId);
    return Promise.all(
      nodes.map(async ({ kind, path, objectKey }): Promise<StarterFile> => {
        if (kind === "folder") return { path, kind };
        const read = kind === "text" ? readNodeText : readNodeBytes;
        return { path, kind, content: await read(sources, objectKey) };
      }),
    );
  });

  return createProjectWithFiles(db, sources, {
    organizationId: targetOrganizationId,
    name: await freeCopyName(db, targetOrganizationId, access.project.name),
    files,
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

  const userTags = await db.select().from(tag).where(eq(tag.userId, userId));
  const byName = new Map(userTags.map((t) => [t.name, t.id]));

  const desiredTagIds = new Set<string>();
  for (const name of names) {
    let tagId = byName.get(name);
    if (!tagId) {
      const [created] = await db
        .insert(tag)
        .values({ userId, name })
        .returning();
      tagId = created.id;
      byName.set(name, tagId);
    }
    desiredTagIds.add(tagId);
  }

  for (const existing of userTags) {
    if (!desiredTagIds.has(existing.id)) {
      await db
        .delete(projectTag)
        .where(
          and(
            eq(projectTag.projectId, projectId),
            eq(projectTag.tagId, existing.id),
          ),
        );
    }
  }
  for (const tagId of desiredTagIds) {
    await db
      .insert(projectTag)
      .values({ projectId, tagId })
      .onConflictDoNothing();
  }
}
