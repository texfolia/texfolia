import * as privateEnv from "$app/env/private";
import { createTwoFilesPatch } from "diff";
import { and, eq, isNull, sql } from "drizzle-orm";
import git from "isomorphic-git";
import webHttp from "isomorphic-git/http/web";
import * as v from "valibot";

import { notifyCollaborationExternalWrite } from "#lib/server/collaboration.ts";
import type { DbConnection } from "#lib/server/db/index.ts";
import { account, project, projectNode } from "#lib/server/db/schema.ts";
import { MemoryFs } from "#lib/server/git/memory-fs.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";
import {
  deleteProjectNode,
  listProjectNodes,
  type ProjectNodeWithPath,
  writeProjectFileByPath,
} from "#lib/server/projects/tree.ts";

function detectKind(filename: string): "text" | "binary" {
  return /\.(png|jpe?g|gif|webp|pdf|eps|ttf|otf|woff2?|zip|tar|gz)$/i.test(
    filename,
  )
    ? "binary"
    : "text";
}

const http: typeof webHttp = {
  async request(options) {
    const response = await webHttp.request({
      ...options,
      fetchOptions: { ...options.fetchOptions, redirect: "manual" },
    });
    if (response.statusCode >= 300 && response.statusCode < 400) {
      throw new Error(
        "The remote redirected the request. Use its current repository URL.",
      );
    }
    return response;
  },
};

const REPO_DIR = "/repo";

export function gitBundleObjectKey(projectId: string): string {
  return `projects/${projectId}/git/bundle.json`;
}

export function parseGitRemote(value: string) {
  const url = URL.parse(value);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  ) {
    throw new Error("Enter an HTTPS GitHub or GitLab repository URL.");
  }
  const provider =
    url.hostname === "github.com"
      ? "github"
      : url.hostname === "gitlab.com"
        ? "gitlab"
        : null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (
    !provider ||
    parts.length < 2 ||
    (provider === "github" && parts.length !== 2) ||
    parts.some((part) => !/^[\w.-]+$/.test(part))
  ) {
    throw new Error("Enter an HTTPS GitHub or GitLab repository URL.");
  }
  return { provider, url: `https://${url.hostname}/${parts.join("/")}` };
}

export async function gitRemoteAuth(
  db: DbConnection,
  userId: string | undefined,
  remoteUrl: string,
) {
  const { provider } = parseGitRemote(remoteUrl);
  if (!userId) return {};
  const [connected] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, provider)))
    .limit(1);
  if (!connected) return {};
  const { createAuth } = await import("#lib/server/auth.ts");
  try {
    const credentials = await createAuth(db, privateEnv).api.getAccessToken({
      body: {
        accountId: connected.id,
        userId,
      },
    });
    if (!credentials.accessToken) return {};
    return {
      onAuth: () => ({
        username: provider === "github" ? "x-access-token" : "oauth2",
        password: credentials.accessToken,
      }),
    };
  } catch {
    throw new Error(
      `Reconnect ${provider === "github" ? "GitHub" : "GitLab"} in Settings to use your account with this repository.`,
    );
  }
}

async function loadGitFs(
  sources: App.Locals["sources"],
  projectId: string,
  defaultBranch: string,
  linkedKey: string | null,
): Promise<MemoryFs> {
  const key = gitBundleObjectKey(projectId);
  if (linkedKey && linkedKey !== key) {
    throw new Error(
      "This project uses a Git archive format this workspace cannot open.",
    );
  }
  const obj = await sources.get(key);
  if (obj) {
    try {
      const fs = MemoryFs.deserialize(
        JSON.parse(await obj.text()) as Record<string, string>,
      );
      await fs.promises.readFile(`${REPO_DIR}/.git/HEAD`);
      return fs;
    } catch {
      throw new Error("This project’s Git working copy could not be read.");
    }
  }
  if (linkedKey) throw new Error("This project’s Git working copy is missing.");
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
  db: DbConnection,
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
      if (!obj) throw new Error(`Saved source missing: ${f.path}`);
      bytes = new Uint8Array(await obj.arrayBuffer());
    }
    await fs.promises.writeFile(`${REPO_DIR}/${f.path}`, bytes);
  }
  return nodes;
}

export async function syncWorktreeToProject(
  db: DbConnection,
  sources: App.Locals["sources"],
  projectId: string,
  files: Map<string, Uint8Array>,
  snapshot?: ProjectNodeWithPath[],
) {
  if (snapshot) {
    await db
      .select({ id: projectNode.id })
      .from(projectNode)
      .where(
        and(
          eq(projectNode.projectId, projectId),
          isNull(projectNode.deletedAt),
        ),
      )
      .for("update");
    await db
      .select({ id: project.id })
      .from(project)
      .where(eq(project.id, projectId))
      .for("update");
  }
  const existing = await listProjectNodes(db, projectId);
  const byPath = new Map(existing.map((n) => [n.path, n]));

  const changes: { nodeId: string; text: string }[] = [];
  if (
    snapshot &&
    (snapshot.length !== existing.length ||
      snapshot.some((node) => {
        const current = byPath.get(node.path);
        return current?.id !== node.id || current.objectKey !== node.objectKey;
      }))
  )
    throw new Error(
      "Project files changed while Git was running. Retry with the latest revision.",
    );

  for (const [relPath, bytes] of files) {
    const node = byPath.get(relPath);
    let kind = node?.kind === "binary" ? "binary" : detectKind(relPath);
    let payload: string | Uint8Array = bytes;
    if (kind === "text") {
      try {
        payload = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes);
        if (payload.includes("\0")) {
          kind = "binary";
          payload = bytes;
        }
      } catch {
        kind = "binary";
      }
    }
    if (node && node.objectKey?.endsWith(`/${await sha256Hex(bytes)}`))
      continue;
    if (node && node.kind !== kind)
      throw new Error(`Cannot replace file type for ${relPath}.`);
    const written = await writeProjectFileByPath(
      db,
      sources,
      projectId,
      relPath,
      payload,
      { kind, expectedObjectKey: node?.objectKey },
    );
    if (!written.ok) throw new Error(written.error);
    if (typeof payload === "string")
      changes.push({ nodeId: written.nodeId, text: payload });
  }

  for (const [relPath, node] of byPath) {
    if (node.kind !== "folder" && !files.has(relPath)) {
      await deleteProjectNode(db, projectId, node.id);
    }
  }
  return changes;
}

export const gitOperationFields = {
  action: v.picklist([
    "diff",
    "stage",
    "unstage",
    "fetch",
    "link",
    "unlink",
    "commit",
    "createBranch",
    "switchBranch",
    "pull",
    "push",
  ]),
  message: v.optional(v.string()),
  path: v.optional(v.string()),
  staged: v.optional(v.boolean()),
  remoteUrl: v.optional(v.string()),
  branch: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1))),
};

export interface GitOperation {
  projectId: string;
  action:
    | "status"
    | "diff"
    | "stage"
    | "unstage"
    | "commit"
    | "createBranch"
    | "switchBranch"
    | "fetch"
    | "pull"
    | "push"
    | "link"
    | "unlink";
  branch?: string;
  message?: string;
  path?: string;
  staged?: boolean;
  remoteUrl?: string;
  userId?: string;
  authorName?: string;
  authorEmail?: string;
  bindings?: App.Platform["env"];
}

export async function runGitOperation(
  db: DbConnection,
  sources: App.Locals["sources"],
  opts: GitOperation,
): Promise<Record<string, unknown>> {
  if (opts.action === "status" || opts.action === "diff") {
    return executeGitOperation(db, sources, opts);
  }
  const updates: { nodeId: string; text: string }[] = [];
  const result = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`git:${opts.projectId}`}, 0))`,
    );
    return executeGitOperation(tx, sources, opts, updates);
  });
  await Promise.all(
    updates.map(({ nodeId, text }) =>
      notifyCollaborationExternalWrite(
        opts.bindings,
        opts.projectId,
        nodeId,
        text,
      ),
    ),
  );
  return result;
}

async function executeGitOperation(
  db: DbConnection,
  sources: App.Locals["sources"],
  opts: GitOperation,
  updates: { nodeId: string; text: string }[] = [],
) {
  const [repo] = await db
    .select({
      gitUrl: project.gitUrl,
      gitObjectKey: project.gitObjectKey,
      gitBranch: project.gitBranch,
    })
    .from(project)
    .where(eq(project.id, opts.projectId));
  if (!repo) throw new Error("Project not found.");
  const defaultBranch = repo.gitBranch || "main";
  const fs = await loadGitFs(
    sources,
    opts.projectId,
    defaultBranch,
    repo.gitObjectKey,
  );
  const remoteUrl = repo.gitUrl;
  const gitOptions = { fs, dir: REPO_DIR };
  const author = {
    name: opts.authorName || "Texfolia User",
    email: opts.authorEmail || "user@texfolia.com",
  };
  if (opts.action === "link") {
    if (remoteUrl) throw new Error("Unlink the current remote first.");
    const { url } = parseGitRemote(opts.remoteUrl ?? "");
    const auth = await gitRemoteAuth(db, opts.userId, url);
    await git.addRemote({ ...gitOptions, remote: "origin", url, force: true });
    const refs = await git.listServerRefs({
      http,
      url,
      prefix: "refs/heads/",
      ...auth,
    });
    if (refs.length)
      await git.fetch({ ...gitOptions, http, remote: "origin", ...auth });
    await saveGitFs(sources, opts.projectId, fs);
    await db
      .update(project)
      .set({ gitUrl: url, gitObjectKey: gitBundleObjectKey(opts.projectId) })
      .where(eq(project.id, opts.projectId));
    return { ok: true, message: "Repository linked." };
  }

  if (opts.action === "unlink") {
    if (remoteUrl) {
      await git.deleteRemote({ ...gitOptions, remote: "origin" });
      await saveGitFs(sources, opts.projectId, fs);
      await db
        .update(project)
        .set({ gitUrl: null, gitObjectKey: null })
        .where(eq(project.id, opts.projectId));
    }
    return { ok: true, message: "Repository unlinked." };
  }

  if (["fetch", "pull", "push"].includes(opts.action)) {
    if (!remoteUrl) throw new Error("Link a Git remote repository first.");
    const { url } = parseGitRemote(remoteUrl);
    await git.addRemote({ ...gitOptions, remote: "origin", url, force: true });
  }

  if (opts.action === "status" || opts.action === "diff") {
    await writeProjectWorktreeToFs(db, sources, opts.projectId, fs);
    const branch =
      (await git.currentBranch({ fs, dir: REPO_DIR })) || defaultBranch;
    const branches = await git.listBranches({ fs, dir: REPO_DIR });
    if (!branches.includes(branch)) branches.push(branch);
    const remoteBranches = remoteUrl
      ? (await git.listBranches({ ...gitOptions, remote: "origin" })).filter(
          (name) => name !== "HEAD" && !branches.includes(name),
        )
      : [];
    const matrix = await git.statusMatrix({ fs, dir: REPO_DIR });
    const changes = matrix.flatMap(([path, head, workdir, stage]) => {
      const staged = stage !== head;
      const unstaged = stage !== workdir;
      if (!staged && !unstaged) return [];
      return [
        {
          path,
          staged,
          unstaged,
          status: head === 0 ? "added" : workdir === 0 ? "deleted" : "modified",
        },
      ];
    });
    if (opts.action === "diff") {
      const worktree = fs.listWorktreeFiles(REPO_DIR);
      const decoder = new TextDecoder();
      const patches: string[] = [];
      for (const [path, head, workdir, stage] of matrix) {
        const target = opts.staged ? stage : workdir;
        if (head === target || (opts.path && opts.path !== path)) continue;
        const oldBytes = head
          ? (
              await git.readBlob({
                ...gitOptions,
                oid: await git.resolveRef({ ...gitOptions, ref: "HEAD" }),
                filepath: path,
              })
            ).blob
          : new Uint8Array();
        const stagedFiles =
          opts.staged && target
            ? await git.walk({
                ...gitOptions,
                trees: [git.STAGE()],
                map: async (entryPath, [entry]) =>
                  entryPath === path ? entry?.content() : undefined,
              })
            : [];
        const newBytes = opts.staged
          ? (stagedFiles.find(
              (content: unknown): content is Uint8Array =>
                content instanceof Uint8Array,
            ) ?? new Uint8Array())
          : (worktree.get(path) ?? new Uint8Array());
        patches.push(
          detectKind(path) === "binary" ||
            oldBytes.includes(0) ||
            newBytes.includes(0)
            ? `Binary file changed: ${path}\n`
            : createTwoFilesPatch(
                head ? `a/${path}` : "/dev/null",
                target ? `b/${path}` : "/dev/null",
                decoder.decode(oldBytes),
                decoder.decode(newBytes),
              ),
        );
      }
      return { ok: true, diff: patches.join("\n") };
    }
    const log = await git.log({ fs, dir: REPO_DIR, depth: 20 }).catch(() => []);
    return {
      ok: true,
      branch,
      branches,
      remoteBranches,
      remoteUrl,
      merge: await readMerge(fs),
      changes,
      commits: log.map((c) => ({
        oid: c.oid,
        branch,
        message: c.commit.message.trim(),
        author: c.commit.author.name,
        createdAt: new Date(c.commit.author.timestamp * 1000).toISOString(),
      })),
    };
  }

  if (
    opts.action === "stage" ||
    opts.action === "unstage" ||
    opts.action === "commit"
  ) {
    await writeProjectWorktreeToFs(db, sources, opts.projectId, fs);
    const matrix = await git.statusMatrix(gitOptions);
    if (opts.action !== "commit") {
      const row = matrix.find(([filepath]) => filepath === opts.path);
      if (!row) throw new Error("File has no Git changes.");
      const [filepath, head, workdir] = row;
      if (opts.action === "unstage" && head) {
        await git.resetIndex({ ...gitOptions, filepath });
      } else if (opts.action === "unstage" || !workdir) {
        await git.remove({ ...gitOptions, filepath });
      } else {
        await git.add({ ...gitOptions, filepath });
      }
      const merge = await readMerge(fs);
      if (merge && opts.action === "unstage") {
        throw new Error("Finish the merge before unstaging files.");
      }
      if (merge?.paths.includes(filepath)) {
        if (workdir) {
          const bytes = fs.listWorktreeFiles(REPO_DIR).get(filepath);
          if (
            bytes &&
            /^(<{7}|={7}|>{7})(?: |$)/m.test(new TextDecoder().decode(bytes))
          ) {
            throw new Error(
              "Resolve the conflict markers before staging this file.",
            );
          }
        }
        merge.paths = merge.paths.filter((path) => path !== filepath);
        await fs.promises.writeFile(MERGE_STATE, JSON.stringify(merge));
      }
      await saveGitFs(sources, opts.projectId, fs);
      return { ok: true };
    }
    const merge = await readMerge(fs);
    if (merge?.paths.length)
      throw new Error(
        "Resolve and stage each conflicted file before committing.",
      );
    if (!merge && !matrix.some(([, head, , stage]) => head !== stage)) {
      throw new Error("Stage at least one change before committing.");
    }
    const sha = await git.commit({
      fs,
      dir: REPO_DIR,
      message: opts.message?.trim() || "Update project files",
      author,
      parent: merge?.parents,
    });
    if (merge) await fs.promises.unlink(MERGE_STATE);
    const branch =
      (await git.currentBranch({ fs, dir: REPO_DIR })) || defaultBranch;
    await saveGitFs(sources, opts.projectId, fs);
    return { ok: true, sha: sha.slice(0, 10), branch };
  }

  if (opts.action === "createBranch") {
    if (await readMerge(fs))
      throw new Error("Finish the merge before changing branches.");
    const next = opts.branch?.trim();
    if (!next || !validBranchName(next)) throw new Error("Invalid branch name");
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
    if (!next || !validBranchName(next)) throw new Error("Invalid branch name");
    const snapshot = await writeProjectWorktreeToFs(
      db,
      sources,
      opts.projectId,
      fs,
    );
    await requireCleanWorktree(gitOptions);
    await git.checkout({ ...gitOptions, ref: next });
    updates.push(
      ...(await syncWorktreeToProject(
        db,
        sources,
        opts.projectId,
        fs.listWorktreeFiles(REPO_DIR),
        snapshot,
      )),
    );
    await saveGitFs(sources, opts.projectId, fs);
    await db
      .update(project)
      .set({ gitBranch: next })
      .where(eq(project.id, opts.projectId));
    return { ok: true, branch: next };
  }

  if (opts.action === "fetch" && remoteUrl) {
    const auth = await gitRemoteAuth(db, opts.userId, remoteUrl);
    await git.fetch({ ...gitOptions, http, remote: "origin", ...auth });
    await saveGitFs(sources, opts.projectId, fs);
    return { ok: true, message: "Fetched origin." };
  }

  if (opts.action === "pull" && remoteUrl) {
    const auth = await gitRemoteAuth(db, opts.userId, remoteUrl);
    const snapshot = await writeProjectWorktreeToFs(
      db,
      sources,
      opts.projectId,
      fs,
    );
    await requireCleanWorktree(gitOptions);
    const branch = (await git.currentBranch(gitOptions)) || defaultBranch;
    const fetched = await git.fetch({
      ...gitOptions,
      http,
      ref: branch,
      remote: "origin",
      ...auth,
    });
    if (!fetched.fetchHead)
      throw new Error(`No origin branch named ${branch}.`);
    const head = await git
      .resolveRef({ ...gitOptions, ref: "HEAD" })
      .catch(() => null);
    let conflict = false;
    if (!head) {
      await git.branch({
        ...gitOptions,
        ref: branch,
        object: fetched.fetchHead,
        checkout: true,
      });
      await git.checkout({ ...gitOptions, ref: branch, force: true });
    } else {
      try {
        await git.merge({
          ...gitOptions,
          ours: branch,
          theirs: `origin/${branch}`,
          author,
          abortOnConflict: false,
        });
        await git.checkout({ ...gitOptions, ref: branch, force: true });
      } catch (err) {
        if (!(err instanceof git.Errors.MergeConflictError)) throw err;
        conflict = true;
        const merge = {
          parents: [head, fetched.fetchHead],
          paths: err.data.filepaths,
        };
        await fs.promises.writeFile(MERGE_STATE, JSON.stringify(merge));
      }
    }
    updates.push(
      ...(await syncWorktreeToProject(
        db,
        sources,
        opts.projectId,
        fs.listWorktreeFiles(REPO_DIR),
        snapshot,
      )),
    );
    await saveGitFs(sources, opts.projectId, fs);
    return {
      ok: true,
      branch,
      conflict,
      note: conflict
        ? "Resolve the marked files, stage them, then commit the merge."
        : `Pulled ${branch}.`,
    };
  }

  if (opts.action === "push" && remoteUrl) {
    const auth = await gitRemoteAuth(db, opts.userId, remoteUrl);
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
      return {
        ok: result.ok !== false,
        branch,
        synced: result.ok !== false,
        note:
          result.ok === false
            ? `Origin rejected the push of ${branch}.`
            : `Pushed ${branch} to origin.`,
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

function validBranchName(name: string) {
  return (
    !name.startsWith("-") &&
    name !== "HEAD" &&
    name !== "@" &&
    !name.includes("..") &&
    !name.includes("@{") &&
    !name.endsWith(".") &&
    !/[\s~^:?*[\\]/u.test(name) &&
    name
      .split("/")
      .every((part) => part && !part.startsWith(".") && !part.endsWith(".lock"))
  );
}

const MERGE_STATE = `${REPO_DIR}/.git/texfolia-merge.json`;

async function readMerge(
  fs: MemoryFs,
): Promise<{ paths: string[]; parents: string[] } | null> {
  const payload = await fs.promises
    .readFile(MERGE_STATE, "utf8")
    .catch(() => null);
  return payload ? JSON.parse(String(payload)) : null;
}

async function requireCleanWorktree(opts: { fs: MemoryFs; dir: string }) {
  if (await readMerge(opts.fs))
    throw new Error("Finish the merge before changing the working tree.");
  const matrix = await git.statusMatrix(opts);
  if (
    matrix.some(
      ([, head, workdir, stage]) => head !== workdir || head !== stage,
    )
  ) {
    throw new Error(
      "Commit your changes before switching branches or pulling.",
    );
  }
}

export async function cloneRemoteIntoProject(
  db: DbConnection,
  sources: App.Locals["sources"],
  opts: {
    projectId: string;
    remoteUrl: string;
    branch?: string;
    userId?: string;
  },
) {
  if (opts.branch && !validBranchName(opts.branch))
    throw new Error("Invalid branch name");
  const fs = new MemoryFs();
  await fs.promises.mkdir(REPO_DIR);
  await git.clone({
    fs,
    http,
    dir: REPO_DIR,
    url: parseGitRemote(opts.remoteUrl).url,
    ...(opts.branch ? { ref: opts.branch } : {}),
    ...(await gitRemoteAuth(db, opts.userId, opts.remoteUrl)),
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
