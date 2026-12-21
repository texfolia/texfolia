import { eq } from "drizzle-orm";
import git from "isomorphic-git";
import http from "isomorphic-git/http/web";

import { notifyCollaborationExternalWrite } from "#lib/server/collaboration.ts";
import { project } from "#lib/server/db/schema.ts";
import { MemoryFs } from "#lib/server/git/memory-fs.ts";
import {
  deleteProjectNode,
  listProjectNodes,
  writeProjectFileByPath,
} from "#lib/server/projects.ts";

export { MemoryFs };

function detectKind(filename: string): "text" | "binary" {
  return /\.(png|jpe?g|gif|webp|pdf|eps|ttf|otf|woff2?|zip|tar|gz)$/i.test(
    filename,
  )
    ? "binary"
    : "text";
}

const REPO_DIR = "/repo";

export function gitBundleObjectKey(projectId: string): string {
  return `projects/${projectId}/git/bundle.json`;
}

async function loadGitFs(
  sources: App.Locals["sources"],
  projectId: string,
  defaultBranch: string,
): Promise<MemoryFs> {
  const obj = await sources.get(gitBundleObjectKey(projectId));
  if (obj) {
    try {
      return MemoryFs.deserialize(
        JSON.parse(await obj.text()) as Record<string, string>,
      );
    } catch {
      // Fall back to initializing a fresh repository when stored bundle is unreadable
    }
  }
  const fs = new MemoryFs();
  await fs.promises.mkdir(REPO_DIR);
  await git.init({ fs, dir: REPO_DIR, defaultBranch: defaultBranch || "main" });
  return fs;
}

async function saveGitFs(
  sources: App.Locals["sources"],
  projectId: string,
  fs: MemoryFs,
) {
  await sources.put(
    gitBundleObjectKey(projectId),
    JSON.stringify(fs.serialize()),
    { contentType: "application/json" },
  );
}

async function writeProjectWorktreeToFs(
  db: App.Locals["db"],
  sources: App.Locals["sources"],
  projectId: string,
  fs: MemoryFs,
) {
  for (const rel of fs.listWorktreeFiles(REPO_DIR).keys()) {
    await fs.promises.unlink(`${REPO_DIR}/${rel}`).catch(() => {});
  }
  const nodes = await listProjectNodes(db, projectId);
  const files = nodes.filter((n) => n.kind !== "folder");
  for (const f of files) {
    let bytes = new Uint8Array(0);
    if (f.objectKey) {
      const obj = await sources.get(f.objectKey);
      if (obj) bytes = new Uint8Array(await obj.arrayBuffer());
    }
    await fs.promises.writeFile(`${REPO_DIR}/${f.path}`, bytes);
  }
}

export async function syncWorktreeToProject(
  db: App.Locals["db"],
  sources: App.Locals["sources"],
  projectId: string,
  files: Map<string, Uint8Array>,
  platformEnv?: App.Platform["env"],
) {
  const existing = await listProjectNodes(db, projectId);
  const byPath = new Map(existing.map((n) => [n.path, n]));

  for (const [relPath, bytes] of files) {
    const kind = detectKind(relPath);
    const payload = kind === "text" ? new TextDecoder().decode(bytes) : bytes;
    const written = await writeProjectFileByPath(
      db,
      sources,
      projectId,
      relPath,
      payload,
      {
        kind,
        contentType:
          kind === "binary"
            ? "application/octet-stream"
            : "text/plain; charset=utf-8",
      },
    );
    if (written.ok && kind === "text" && typeof payload === "string") {
      await notifyCollaborationExternalWrite(
        platformEnv,
        projectId,
        written.nodeId,
        payload,
      );
    }
  }

  for (const [relPath, node] of byPath) {
    if (node.kind !== "folder" && !files.has(relPath)) {
      await deleteProjectNode(db, projectId, node.id);
    }
  }
}

export async function runGitOperation(
  db: App.Locals["db"],
  sources: App.Locals["sources"],
  opts: {
    projectId: string;
    action:
      "status" | "commit" | "createBranch" | "switchBranch" | "pull" | "push";
    remoteUrl?: string | null;
    defaultBranch?: string | null;
    branch?: string;
    message?: string;
    authorName?: string;
    authorEmail?: string;
    authToken?: string;
  },
) {
  const defaultBranch = opts.defaultBranch || "main";
  const fs = await loadGitFs(sources, opts.projectId, defaultBranch);
  const author = {
    name: opts.authorName || "Texfolia User",
    email: opts.authorEmail || "user@texfolia.com",
  };
  const auth = opts.authToken
    ? { onAuth: () => ({ username: opts.authToken! }) }
    : {};

  if (opts.remoteUrl) {
    await git
      .addRemote({
        fs,
        dir: REPO_DIR,
        remote: "origin",
        url: opts.remoteUrl,
        force: true,
      })
      .catch(() => {});
  }

  if (opts.action === "status") {
    await writeProjectWorktreeToFs(db, sources, opts.projectId, fs);
    const branch =
      (await git.currentBranch({ fs, dir: REPO_DIR })) || defaultBranch;
    const branches = await git.listBranches({ fs, dir: REPO_DIR });
    if (!branches.includes(branch)) branches.push(branch);
    const matrix = await git.statusMatrix({ fs, dir: REPO_DIR });
    const changes: {
      path: string;
      status: "added" | "modified" | "deleted";
    }[] = [];
    for (const [filepath, head, workdir] of matrix) {
      if (head === 0 && workdir === 2)
        changes.push({ path: filepath, status: "added" });
      else if (head === 1 && workdir === 2)
        changes.push({ path: filepath, status: "modified" });
      else if (head === 1 && workdir === 0)
        changes.push({ path: filepath, status: "deleted" });
    }
    const log = await git.log({ fs, dir: REPO_DIR, depth: 20 }).catch(() => []);
    return {
      ok: true,
      branch,
      branches,
      changes,
      commits: log.map((c) => ({
        sha: c.oid.slice(0, 10),
        branch,
        message: c.commit.message.trim(),
        author: c.commit.author.name,
        createdAt: new Date(c.commit.author.timestamp * 1000).toISOString(),
      })),
    };
  }

  if (opts.action === "commit") {
    await writeProjectWorktreeToFs(db, sources, opts.projectId, fs);
    const matrix = await git.statusMatrix({ fs, dir: REPO_DIR });
    for (const [filepath, , workdir] of matrix) {
      if (workdir === 0) await git.remove({ fs, dir: REPO_DIR, filepath });
      else await git.add({ fs, dir: REPO_DIR, filepath });
    }
    const sha = await git.commit({
      fs,
      dir: REPO_DIR,
      message: opts.message?.trim() || "Update project files",
      author,
    });
    const branch =
      (await git.currentBranch({ fs, dir: REPO_DIR })) || defaultBranch;
    await saveGitFs(sources, opts.projectId, fs);
    return { ok: true, sha: sha.slice(0, 10), branch };
  }

  if (opts.action === "createBranch") {
    const next = opts.branch?.trim();
    if (!next || /\s/.test(next)) throw new Error("Invalid branch name");
    const hasCommits =
      (await git.log({ fs, dir: REPO_DIR, depth: 1 }).catch(() => [])).length >
      0;
    if (hasCommits) {
      await git.branch({ fs, dir: REPO_DIR, ref: next, checkout: true });
    } else {
      await git.init({ fs, dir: REPO_DIR, defaultBranch: next });
    }
    await saveGitFs(sources, opts.projectId, fs);
    await db
      .update(project)
      .set({ gitBranch: next })
      .where(eq(project.id, opts.projectId));
    const branches = await git.listBranches({ fs, dir: REPO_DIR });
    if (!branches.includes(next)) branches.push(next);
    return { ok: true, branch: next, branches };
  }

  if (opts.action === "switchBranch") {
    const next = opts.branch?.trim();
    if (!next) throw new Error("Branch name required");
    await git.checkout({ fs, dir: REPO_DIR, ref: next, force: true });
    await syncWorktreeToProject(
      db,
      sources,
      opts.projectId,
      fs.listWorktreeFiles(REPO_DIR),
    );
    await saveGitFs(sources, opts.projectId, fs);
    await db
      .update(project)
      .set({ gitBranch: next })
      .where(eq(project.id, opts.projectId));
    return { ok: true, branch: next };
  }

  if (opts.action === "pull") {
    if (!opts.remoteUrl) {
      return {
        ok: false,
        branch: defaultBranch,
        note: "Link a Git remote repository URL first.",
      };
    }
    await writeProjectWorktreeToFs(db, sources, opts.projectId, fs);
    const branch =
      (await git.currentBranch({ fs, dir: REPO_DIR })) || defaultBranch;
    try {
      await git.pull({
        fs,
        http,
        dir: REPO_DIR,
        ref: branch,
        singleBranch: true,
        author,
        ...auth,
      });
      await syncWorktreeToProject(
        db,
        sources,
        opts.projectId,
        fs.listWorktreeFiles(REPO_DIR),
      );
      await saveGitFs(sources, opts.projectId, fs);
      const [head] = await git
        .log({ fs, dir: REPO_DIR, depth: 1 })
        .catch(() => []);
      return {
        ok: true,
        branch,
        synced: true,
        remoteHead: head?.oid ?? null,
        note: `Pulled ${branch}${head ? ` (${head.oid.slice(0, 8)})` : ""}.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Pull failed";
      const conflict = /merge|conflict|abort/i.test(msg);
      return {
        ok: false,
        conflict,
        branch,
        note: conflict
          ? `Merge conflict on ${branch}. Local edits were preserved.`
          : `Remote pull failed: ${msg}`,
      };
    }
  }

  if (opts.action === "push") {
    if (!opts.remoteUrl) {
      return {
        ok: false,
        branch: defaultBranch,
        note: "Link a Git remote repository URL first.",
      };
    }
    const branch =
      (await git.currentBranch({ fs, dir: REPO_DIR })) || defaultBranch;
    try {
      const result = await git.push({
        fs,
        http,
        dir: REPO_DIR,
        remote: "origin",
        ref: branch,
        ...auth,
      });
      await saveGitFs(sources, opts.projectId, fs);
      return {
        ok: result.ok !== false,
        branch,
        synced: result.ok !== false,
        note: `Pushed ${branch} to origin.`,
      };
    } catch (err) {
      return {
        ok: false,
        branch,
        note:
          err instanceof Error
            ? `Remote push failed: ${err.message}`
            : "Remote push failed.",
      };
    }
  }

  return { ok: true, branch: defaultBranch };
}

export async function cloneRemoteIntoProject(
  db: App.Locals["db"],
  sources: App.Locals["sources"],
  opts: {
    projectId: string;
    remoteUrl: string;
    branch?: string;
    authToken?: string;
  },
) {
  const fs = new MemoryFs();
  await fs.promises.mkdir(REPO_DIR);
  await git.clone({
    fs,
    http,
    dir: REPO_DIR,
    url: opts.remoteUrl,
    ...(opts.branch ? { ref: opts.branch } : {}),
    singleBranch: true,
    depth: 10,
    ...(opts.authToken
      ? { onAuth: () => ({ username: opts.authToken! }) }
      : {}),
  });
  const branch =
    (await git.currentBranch({ fs, dir: REPO_DIR })) || opts.branch || "main";
  const files = fs.listWorktreeFiles(REPO_DIR);
  await syncWorktreeToProject(db, sources, opts.projectId, files);
  await saveGitFs(sources, opts.projectId, fs);
  await db
    .update(project)
    .set({ gitUrl: opts.remoteUrl, gitBranch: branch })
    .where(eq(project.id, opts.projectId));
  return { branch, fileCount: files.size };
}
