import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";

import type { Db } from "#lib/server/db/index.ts";
import {
  member,
  project,
  projectCollaborator,
  projectJob,
  projectNode,
  projectShareLink,
  projectTag,
  projectTeam,
  tag,
  teamMember,
  user,
} from "#lib/server/db/schema.ts";
import type { ObjectBucket } from "#lib/server/storage.ts";

export type ProjectRole = "owner" | "editor" | "reviewer" | "viewer";

const roleRank: Record<ProjectRole, number> = {
  viewer: 1,
  reviewer: 2,
  editor: 3,
  owner: 4,
};

export function canWrite(role: ProjectRole): boolean {
  return roleRank[role] >= roleRank.editor;
}

export function canComment(role: ProjectRole): boolean {
  return roleRank[role] >= roleRank.reviewer;
}

export function canManage(role: ProjectRole): boolean {
  return role === "owner";
}

export function strongerRole(
  a: ProjectRole | null,
  b: ProjectRole | null,
): ProjectRole | null {
  if (!a) return b;
  if (!b) return a;
  return roleRank[a] >= roleRank[b] ? a : b;
}

export interface ProjectNodeRow {
  id: string;
  projectId: string;
  parentId: string | null;
  name: string;
  kind: "folder" | "text" | "binary";
  objectKey: string | null;
  sizeBytes: bigint;
  updatedAt: Date;
}

export interface ProjectNodeWithPath extends Omit<
  ProjectNodeRow,
  "sizeBytes" | "updatedAt"
> {
  path: string;
  sizeBytes: number;
  updatedAt: string;
}

export function buildNodePaths(nodes: ProjectNodeRow[]): ProjectNodeWithPath[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const pathCache = new Map<string, string>();

  function pathOf(node: ProjectNodeRow): string {
    const cached = pathCache.get(node.id);
    if (cached) return cached;
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    const full = parent ? `${pathOf(parent)}/${node.name}` : node.name;
    pathCache.set(node.id, full);
    return full;
  }

  return nodes
    .map((node) => ({
      id: node.id,
      projectId: node.projectId,
      parentId: node.parentId,
      name: node.name,
      kind: node.kind,
      objectKey: node.objectKey,
      sizeBytes: Number(node.sizeBytes),
      updatedAt: node.updatedAt.toISOString(),
      path: pathOf(node),
    }))
    .sort((a, b) => {
      if (a.kind === "folder" && b.kind !== "folder") return -1;
      if (a.kind !== "folder" && b.kind === "folder") return 1;
      return a.path.localeCompare(b.path);
    });
}

export function pickMainFile(
  nodes: ProjectNodeWithPath[],
  configured?: string | null,
): ProjectNodeWithPath | undefined {
  const textFiles = nodes.filter((n) => n.kind === "text");
  if (configured) {
    const exact = textFiles.find((n) => n.path === configured);
    if (exact) return exact;
  }
  return (
    textFiles.find((n) => n.path === "main.tex") ??
    textFiles.find((n) => n.path.endsWith(".tex")) ??
    textFiles[0]
  );
}

export async function resolveProjectAccess(
  db: Db,
  projectId: string,
  userId: string | null,
  shareToken?: string | null,
): Promise<{
  project: typeof project.$inferSelect;
  role: ProjectRole;
  guest: boolean;
} | null> {
  const [proj] = await db
    .select()
    .from(project)
    .where(and(eq(project.id, projectId), isNull(project.deletedAt)))
    .limit(1);
  if (!proj) return null;

  let role: ProjectRole | null = null;
  let guest = false;

  if (userId) {
    if (proj.ownerId === userId) {
      role = "owner";
    }

    if (proj.organizationId) {
      const [orgMember] = await db
        .select({ role: member.role })
        .from(member)
        .where(
          and(
            eq(member.organizationId, proj.organizationId),
            eq(member.userId, userId),
          ),
        )
        .limit(1);
      if (orgMember) {
        if (orgMember.role === "owner" || orgMember.role === "admin") {
          role = strongerRole(role, "owner");
        } else if (proj.memberRole) {
          role = strongerRole(role, proj.memberRole);
        }
      }

      const teams = await db
        .select({ role: projectTeam.role })
        .from(projectTeam)
        .innerJoin(teamMember, eq(teamMember.teamId, projectTeam.teamId))
        .where(
          and(
            eq(projectTeam.projectId, projectId),
            eq(teamMember.userId, userId),
          ),
        );
      for (const t of teams) role = strongerRole(role, t.role);
    }

    const collabs = await db
      .select({ role: projectCollaborator.role })
      .from(projectCollaborator)
      .where(
        and(
          eq(projectCollaborator.projectId, projectId),
          eq(projectCollaborator.userId, userId),
        ),
      );
    for (const c of collabs) role = strongerRole(role, c.role);
  }

  if (!role && shareToken) {
    const tokenHash = await sha256Hex(shareToken);
    const [link] = await db
      .select()
      .from(projectShareLink)
      .where(
        and(
          eq(projectShareLink.projectId, projectId),
          eq(projectShareLink.tokenHash, tokenHash),
        ),
      )
      .limit(1);
    if (link) {
      role = link.role;
      guest = true;
    }
  }

  if (!role) return null;
  return { project: proj, role, guest };
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes =
    typeof input === "string" ? new TextEncoder().encode(input) : input;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function saveNodeContent(
  db: Db,
  sources: ObjectBucket,
  projectId: string,
  nodeId: string,
  content: string | Uint8Array,
  contentType = "text/plain; charset=utf-8",
): Promise<{ objectKey: string; sizeBytes: number }> {
  const bytes =
    typeof content === "string" ? new TextEncoder().encode(content) : content;
  const hash = await sha256Hex(bytes);
  const objectKey = `projects/${projectId}/sources/${hash}`;
  await sources.put(objectKey, bytes, { contentType });

  await db
    .update(projectNode)
    .set({
      objectKey,
      sizeBytes: BigInt(bytes.byteLength),
      updatedAt: new Date(),
    })
    .where(
      and(eq(projectNode.id, nodeId), eq(projectNode.projectId, projectId)),
    );

  await db
    .update(project)
    .set({ updatedAt: new Date() })
    .where(eq(project.id, projectId));

  return { objectKey, sizeBytes: bytes.byteLength };
}

export async function readNodeText(
  sources: ObjectBucket,
  objectKey: string | null,
): Promise<string> {
  if (!objectKey) return "";
  const obj = await sources.get(objectKey);
  return obj ? obj.text() : "";
}

export async function listUserProjects(
  db: Db,
  userId: string,
  view: "all" | "trash" = "all",
) {
  if (view === "trash") {
    const trashed = await db
      .select()
      .from(project)
      .where(
        and(
          eq(project.ownerId, userId),
          isNull(project.deletedAt) ? undefined : undefined,
        ),
      );
    // Filter trashed projects explicitly
    return trashed
      .filter((p) => p.deletedAt !== null)
      .sort(
        (a, b) => (b.deletedAt?.getTime() ?? 0) - (a.deletedAt?.getTime() ?? 0),
      )
      .map((p) => ({
        id: p.id,
        name: p.name,
        role: "owner" as ProjectRole,
        canManage: true,
        updatedAt: (p.deletedAt ?? p.updatedAt).toISOString(),
        latestBuildId: null as string | null,
        tags: [] as { name: string; color: string }[],
        collaborators: [] as { id: string; name: string; role: string }[],
      }));
  }

  const orgMemberships = await db
    .select({ organizationId: member.organizationId, role: member.role })
    .from(member)
    .where(eq(member.userId, userId));
  const orgIds = orgMemberships.map((m) => m.organizationId);

  const collabRows = await db
    .select({
      projectId: projectCollaborator.projectId,
      role: projectCollaborator.role,
    })
    .from(projectCollaborator)
    .where(eq(projectCollaborator.userId, userId));
  const collabProjectIds = collabRows.map((c) => c.projectId);

  const conditions = [eq(project.ownerId, userId)];
  if (orgIds.length > 0)
    conditions.push(inArray(project.organizationId, orgIds));
  if (collabProjectIds.length > 0)
    conditions.push(inArray(project.id, collabProjectIds));

  const rows = await db
    .select()
    .from(project)
    .where(and(isNull(project.deletedAt), or(...conditions)))
    .orderBy(desc(project.updatedAt))
    .limit(100);

  if (rows.length === 0) return [];

  const projectIds = rows.map((r) => r.id);
  const [tags, allCollabs, succeededJobs] = await Promise.all([
    db
      .select({
        projectId: projectTag.projectId,
        name: tag.name,
        color: tag.color,
      })
      .from(projectTag)
      .innerJoin(tag, eq(tag.id, projectTag.tagId))
      .where(
        and(eq(tag.userId, userId), inArray(projectTag.projectId, projectIds)),
      ),
    db
      .select({
        projectId: projectCollaborator.projectId,
        userId: user.id,
        name: user.name,
        role: projectCollaborator.role,
      })
      .from(projectCollaborator)
      .innerJoin(user, eq(user.id, projectCollaborator.userId))
      .where(inArray(projectCollaborator.projectId, projectIds)),
    db
      .select({
        id: projectJob.id,
        projectId: projectJob.projectId,
      })
      .from(projectJob)
      .where(
        and(
          inArray(projectJob.projectId, projectIds),
          eq(projectJob.status, "succeeded"),
        ),
      )
      .orderBy(desc(projectJob.createdAt)),
  ]);

  const latestBuildByProject = new Map<string, string>();
  for (const j of succeededJobs) {
    if (!latestBuildByProject.has(j.projectId)) {
      latestBuildByProject.set(j.projectId, j.id);
    }
  }

  const tagsByProject = new Map<string, { name: string; color: string }[]>();
  for (const t of tags) {
    const list = tagsByProject.get(t.projectId) ?? [];
    list.push({ name: t.name, color: t.color });
    tagsByProject.set(t.projectId, list);
  }
  for (const list of tagsByProject.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }

  const collabsByProject = new Map<
    string,
    { id: string; name: string; role: string }[]
  >();
  for (const c of allCollabs) {
    const list = collabsByProject.get(c.projectId) ?? [];
    list.push({ id: c.userId, name: c.name, role: c.role });
    collabsByProject.set(c.projectId, list);
  }

  const orgRoleByOrg = new Map(
    orgMemberships.map((m) => [m.organizationId, m.role]),
  );
  const collabRoleByProject = new Map(
    collabRows.map((c) => [c.projectId, c.role]),
  );

  return rows.map((p) => {
    let role: ProjectRole = "viewer";
    if (p.ownerId === userId) role = "owner";
    else if (
      p.organizationId &&
      ["owner", "admin"].includes(orgRoleByOrg.get(p.organizationId) ?? "")
    )
      role = "owner";
    else if (collabRoleByProject.has(p.id))
      role = collabRoleByProject.get(p.id)!;
    else if (p.organizationId && p.memberRole) role = p.memberRole;

    return {
      id: p.id,
      name: p.name,
      role,
      canManage: canManage(role),
      updatedAt: p.updatedAt.toISOString(),
      latestBuildId: latestBuildByProject.get(p.id) ?? null,
      tags: tagsByProject.get(p.id) ?? [],
      collaborators: collabsByProject.get(p.id) ?? [],
    };
  });
}

export interface StarterFile {
  path: string;
  content: string;
}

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
  sources: ObjectBucket,
  opts: {
    ownerId?: string;
    organizationId?: string;
    name: string;
    files: StarterFile[];
  },
) {
  const [created] = await db
    .insert(project)
    .values({
      ownerId: opts.ownerId ?? null,
      organizationId: opts.organizationId ?? null,
      name: opts.name.trim() || "Untitled Project",
      configEngine: "pdflatex",
      configMainFile: "main.tex",
    })
    .returning();

  const folderIds = new Map<string, string>();

  async function ensureFolder(dirPath: string): Promise<string | null> {
    if (!dirPath) return null;
    const existing = folderIds.get(dirPath);
    if (existing) return existing;
    const parts = dirPath.split("/");
    const name = parts.pop()!;
    const parentId = await ensureFolder(parts.join("/"));
    const [folder] = await db
      .insert(projectNode)
      .values({
        projectId: created.id,
        parentId,
        name,
        kind: "folder",
        objectKey: null,
        sizeBytes: 0n,
      })
      .returning();
    folderIds.set(dirPath, folder.id);
    return folder.id;
  }

  for (const file of opts.files) {
    const normalized = file.path.replace(/^\/+/, "");
    const parts = normalized.split("/");
    const name = parts.pop()!;
    const parentId = await ensureFolder(parts.join("/"));
    const bytes = new TextEncoder().encode(file.content);
    const hash = await sha256Hex(bytes);
    const objectKey = `projects/${created.id}/sources/${hash}`;
    await sources.put(objectKey, bytes, {
      contentType: "text/plain; charset=utf-8",
    });
    await db.insert(projectNode).values({
      projectId: created.id,
      parentId,
      name,
      kind: "text",
      objectKey,
      sizeBytes: BigInt(bytes.byteLength),
    });
  }

  return created;
}
