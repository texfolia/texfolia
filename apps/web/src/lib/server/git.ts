import { and, eq, isNull } from "drizzle-orm";
import git from "isomorphic-git";
import http from "isomorphic-git/http/web";

import { syncLocalRoomText } from "#lib/server/collaboration.ts";
import { project, projectNode } from "#lib/server/db/schema.ts";
import { buildNodePaths, sha256Hex } from "#lib/server/projects.ts";

function detectKind(filename: string): "text" | "binary" {
  return /\.(png|jpe?g|gif|webp|pdf|eps|ttf|otf|woff2?|zip|tar|gz)$/i.test(
    filename,
  )
    ? "binary"
    : "text";
}

/** Minimal POSIX-compatible in-memory FS for isomorphic-git (supports binary & nested paths). */
export class MemoryFs {
  private files = new Map<string, Uint8Array>();
  private dirs = new Set<string>(["/"]);

  private norm(p: string): string {
    const parts: string[] = [];
    for (const seg of p.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    return "/" + parts.join("/");
  }

  private ensureParent(p: string) {
    const parts = this.norm(p).split("/").filter(Boolean);
    let cur = "";
    for (let i = 0; i < parts.length - 1; i++) {
      cur += "/" + parts[i];
      this.dirs.add(cur);
    }
  }

  private enoent(p: string) {
    const err = new Error(
      `ENOENT: no such file or directory, '${p}'`,
    ) as Error & {
      code: string;
    };
    err.code = "ENOENT";
    return err;
  }

  private eexist(p: string) {
    const err = new Error(`EEXIST: file already exists, '${p}'`) as Error & {
      code: string;
    };
    err.code = "EEXIST";
    return err;
  }

  serialize(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.files) {
      out[k] = Buffer.from(v).toString("base64");
    }
    return out;
  }

  static deserialize(data: Record<string, string>): MemoryFs {
    const fs = new MemoryFs();
    for (const [k, b64] of Object.entries(data)) {
      const p = fs.norm(k);
      fs.ensureParent(p);
      fs.files.set(p, new Uint8Array(Buffer.from(b64, "base64")));
    }
    return fs;
  }

  listWorktreeFiles(prefix = "/repo"): Map<string, Uint8Array> {
    const base = this.norm(prefix);
    const out = new Map<string, Uint8Array>();
    for (const [k, v] of this.files) {
      if (!k.startsWith(base + "/")) continue;
      const rel = k.slice(base.length + 1);
      if (rel === ".git" || rel.startsWith(".git/")) continue;
      out.set(rel, v);
    }
    return out;
  }

  promises = {
    readFile: async (
      p: string,
      opts?: string | { encoding?: string },
    ): Promise<Uint8Array | string> => {
      const k = this.norm(p);
      const data = this.files.get(k);
      if (!data) throw this.enoent(k);
      const enc = typeof opts === "string" ? opts : opts?.encoding;
      if (enc === "utf8" || enc === "utf-8") {
        return new TextDecoder().decode(data);
      }
      return data.slice();
    },
    writeFile: async (p: string, data: Uint8Array | string): Promise<void> => {
      const k = this.norm(p);
      this.ensureParent(k);
      const bytes =
        typeof data === "string"
          ? new TextEncoder().encode(data)
          : new Uint8Array(data);
      this.files.set(k, bytes);
    },
    unlink: async (p: string): Promise<void> => {
      const k = this.norm(p);
      if (!this.files.delete(k)) throw this.enoent(k);
    },
    readdir: async (p: string): Promise<string[]> => {
      const k = this.norm(p);
      if (!this.dirs.has(k)) throw this.enoent(k);
      const prefix = k === "/" ? "/" : k + "/";
      const children = new Set<string>();
      for (const d of this.dirs) {
        if (d.startsWith(prefix)) {
          const rest = d.slice(prefix.length).split("/")[0];
          if (rest) children.add(rest);
        }
      }
      for (const f of this.files.keys()) {
        if (f.startsWith(prefix)) {
          const rest = f.slice(prefix.length).split("/")[0];
          if (rest) children.add(rest);
        }
      }
      return Array.from(children);
    },
    mkdir: async (p: string): Promise<void> => {
      const k = this.norm(p);
      if (this.dirs.has(k) || this.files.has(k)) throw this.eexist(k);
      this.ensureParent(k);
      this.dirs.add(k);
    },
    rmdir: async (p: string): Promise<void> => {
      const k = this.norm(p);
      if (!this.dirs.has(k)) throw this.enoent(k);
      this.dirs.delete(k);
    },
    stat: async (p: string) => {
      const k = this.norm(p);
      if (this.dirs.has(k)) {
        return {
          type: "dir" as const,
          mode: 0o040755,
          size: 0,
          ino: 0,
          mtimeMs: Date.now(),
          ctimeMs: Date.now(),
          uid: 1,
          gid: 1,
          dev: 1,
          isFile: () => false,
          isDirectory: () => true,
          isSymbolicLink: () => false,
        };
      }
      const data = this.files.get(k);
      if (!data) throw this.enoent(k);
      return {
        type: "file" as const,
        mode: 0o100644,
        size: data.byteLength,
        ino: 0,
        mtimeMs: Date.now(),
        ctimeMs: Date.now(),
        uid: 1,
        gid: 1,
        dev: 1,
        isFile: () => true,
        isDirectory: () => false,
        isSymbolicLink: () => false,
      };
    },
    lstat: async (p: string) => this.promises.stat(p),
    readlink: async (p: string) => {
      throw this.enoent(p);
    },
    symlink: async () => {},
    chmod: async () => {},
  };
}

const REPO_DIR = "/repo";

async function loadGitFs(
  sources: App.Locals["sources"],
  projectId: string,
  defaultBranch: string,
): Promise<MemoryFs> {
  const obj = await sources.get(`projects/${projectId}/git/bundle.json`);
  if (obj) {
    try {
      return MemoryFs.deserialize(
        JSON.parse(await obj.text()) as Record<string, string>,
      );
    } catch {}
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
    `projects/${projectId}/git/bundle.json`,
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
  // Clear existing non-.git files in /repo
  for (const rel of fs.listWorktreeFiles(REPO_DIR).keys()) {
    await fs.promises.unlink(`${REPO_DIR}/${rel}`).catch(() => {});
  }
  const raw = await db
    .select()
    .from(projectNode)
    .where(
      and(eq(projectNode.projectId, projectId), isNull(projectNode.deletedAt)),
    );
  const files = buildNodePaths(raw).filter((n) => n.kind !== "folder");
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
) {
  const existing = await db
    .select()
    .from(projectNode)
    .where(
      and(eq(projectNode.projectId, projectId), isNull(projectNode.deletedAt)),
    );
  const byPath = new Map(buildNodePaths(existing).map((n) => [n.path, n]));
  const folderIds = new Map<string, string>(
    buildNodePaths(existing)
      .filter((n) => n.kind === "folder")
      .map((n) => [n.path, n.id]),
  );

  const ensureFolder = async (folderPath: string): Promise<string | null> => {
    if (!folderPath) return null;
    if (folderIds.has(folderPath)) return folderIds.get(folderPath)!;
    const parts = folderPath.split("/");
    let cur = "";
    let parentId: string | null = null;
    for (const seg of parts) {
      cur = cur ? `${cur}/${seg}` : seg;
      if (folderIds.has(cur)) {
        parentId = folderIds.get(cur)!;
      } else {
        const id = crypto.randomUUID();
        await db.insert(projectNode).values({
          id,
          projectId,
          parentId,
          name: seg,
          kind: "folder",
          sizeBytes: 0n,
        });
        folderIds.set(cur, id);
        parentId = id;
      }
    }
    return parentId;
  };

  for (const [relPath, bytes] of files) {
    const slash = relPath.lastIndexOf("/");
    const dirPath = slash === -1 ? "" : relPath.slice(0, slash);
    const name = slash === -1 ? relPath : relPath.slice(slash + 1);
    const hash = await sha256Hex(bytes);
    const objectKey = `projects/${projectId}/sources/${hash}`;
    const kind = detectKind(name);
    await sources.put(objectKey, bytes, {
      contentType:
        kind === "binary" ? "application/octet-stream" : "text/plain",
    });

    const cur = byPath.get(relPath);
    if (cur && cur.kind !== "folder") {
      await db
        .update(projectNode)
        .set({
          objectKey,
          sizeBytes: BigInt(bytes.byteLength),
          updatedAt: new Date(),
        })
        .where(eq(projectNode.id, cur.id));
      if (kind !== "binary") {
        syncLocalRoomText(projectId, cur.id, new TextDecoder().decode(bytes));
      }
    } else {
      const parentId = await ensureFolder(dirPath);
      const id = crypto.randomUUID();
      await db.insert(projectNode).values({
        id,
        projectId,
        parentId,
        name,
        kind,
        objectKey,
        sizeBytes: BigInt(bytes.byteLength),
      });
    }
  }

  // Soft-delete files removed by checkout/pull
  for (const [relPath, node] of byPath) {
    if (node.kind !== "folder" && !files.has(relPath)) {
      await db
        .update(projectNode)
        .set({ deletedAt: new Date() })
        .where(eq(projectNode.id, node.id));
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
