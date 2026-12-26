import fs from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

import {
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { env } from "cloudflare:workers";
import { createTwoFilesPatch } from "diff";
import { and, eq, isNull, sql } from "drizzle-orm";
import git from "isomorphic-git";
import webHttp from "isomorphic-git/http/web";
import * as v from "valibot";

import type { Auth } from "#lib/server/auth.ts";
import {
  announce,
  checkpointDrafts,
  reconcileDocuments,
} from "#lib/server/collaboration.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { account, project, projectNode } from "#lib/server/db/schema.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";
import {
  collectGarbage,
  discardObjects,
  withProjectObjects,
} from "#lib/server/projects/garbage.ts";
import {
  deleteProjectNode,
  listProjectNodes,
  type ProjectNodeWithPath,
  readNodeBytes,
  writeProjectFileByPath,
} from "#lib/server/projects/tree.ts";
import { isBinaryName, sourceContent } from "#lib/server/projects/uploads.ts";
import type { Services } from "#lib/server/services.ts";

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

const bundleRoot = "/repo/";
const mergeState = ".git/texfolia-merge.json";
const bundleSchema = v.record(v.string(), v.pipe(v.string(), v.base64()));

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

async function gitRemoteAuth(
  db: Db | Transaction,
  auth: Auth,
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
  try {
    const credentials = await auth.api.getAccessToken({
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

async function listFiles(dir: string, { worktree = false } = {}) {
  const files = new Map<string, Uint8Array>();
  const directories = [dir];
  for (const directory of directories) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (worktree && directory === dir && entry.name === ".git") continue;
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error("Symbolic links are unsupported in project files.");
      }
      if (entry.isDirectory()) directories.push(path);
      if (entry.isFile()) files.set(relative(dir, path), await readFile(path));
    }
  }
  return files;
}

async function loadGitFs(
  sources: S3Client,
  dir: string,
  projectId: string,
  defaultBranch: string,
  linkedKey: string | null,
) {
  const key = gitBundleObjectKey(projectId);
  if (linkedKey && linkedKey !== key) {
    throw new Error(
      "This project uses a Git archive format this workspace cannot open.",
    );
  }
  const response = await sources
    .send(new GetObjectCommand({ Bucket: env.SOURCES_BUCKET, Key: key }))
    .catch((error: unknown) => {
      if (error instanceof NoSuchKey) return null;
      throw error;
    });
  if (response?.Body) {
    try {
      const bundle = v.parse(
        bundleSchema,
        JSON.parse(await response.Body.transformToString()),
      );
      for (const [key, value] of Object.entries(bundle)) {
        if (!key.startsWith(bundleRoot))
          throw new Error("Invalid Git bundle path");
        const path = key.slice(bundleRoot.length);
        if (
          path
            .split("/")
            .some(
              (part) =>
                !part ||
                part === "." ||
                part === ".." ||
                part.includes("\\") ||
                part.includes("\0"),
            )
        ) {
          throw new Error("Invalid Git bundle path");
        }
        if (!path.startsWith(".git/")) continue;
        const target = join(dir, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, Buffer.from(value, "base64"));
      }
      await readFile(join(dir, ".git", "HEAD"));
      return;
    } catch {
      throw new Error("This project’s Git working copy could not be read.");
    }
  }
  if (linkedKey) throw new Error("This project’s Git working copy is missing.");
  await git.init({ fs, dir, defaultBranch });
}

async function saveGitFs(sources: S3Client, projectId: string, dir: string) {
  const files = await listFiles(join(dir, ".git"));
  const bundle = Object.fromEntries(
    Array.from(files, ([path, bytes]) => [
      `${bundleRoot}.git/${path}`,
      Buffer.from(bytes).toString("base64"),
    ]),
  );
  await sources.send(
    new PutObjectCommand({
      Bucket: env.SOURCES_BUCKET,
      Key: gitBundleObjectKey(projectId),
      Body: JSON.stringify(bundle),
      ContentType: "application/json",
    }),
  );
}

async function writeProjectWorktreeToFs(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  dir: string,
) {
  const nodes = await listProjectNodes(db, projectId);
  for (const file of nodes) {
    if (file.kind === "folder") continue;
    if (
      file.path.split("/").some((segment) => segment.toLowerCase() === ".git")
    ) {
      throw new Error("Project paths cannot contain .git when using Git.");
    }
    const target = join(dir, file.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, await readNodeBytes(sources, file.objectKey));
  }
  return nodes;
}

/** A file that Git wrote, which live documents and cleanup need to know of. */
type WrittenFile = {
  nodeId: string;
  path: string;
  objectKey: string;
  kind: "text" | "binary";
};

export async function syncWorktreeToProject(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  files: Map<string, Uint8Array>,
  written: WrittenFile[],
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
    const { kind, content } =
      node?.kind === "binary"
        ? { kind: node.kind, content: bytes }
        : sourceContent(relPath, bytes);
    if (node && node.objectKey?.endsWith(`/${await sha256Hex(bytes)}`))
      continue;
    if (node && node.kind !== kind)
      throw new Error(`Cannot replace file type for ${relPath}.`);
    const saved = await writeProjectFileByPath(
      db,
      sources,
      projectId,
      relPath,
      content,
      { kind, expectedObjectKey: node?.objectKey },
    );
    if (!saved.ok) throw new Error(saved.error);
    written.push({ ...saved, kind });
  }

  for (const [relPath, node] of byPath) {
    if (node.kind !== "folder" && !files.has(relPath)) {
      await deleteProjectNode(db, projectId, node.id);
    }
  }
}

export const gitOperationSchema = v.object({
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
    "deleteBranch",
    "abortMerge",
    "pull",
    "push",
  ]),
  message: v.optional(v.pipe(v.string(), v.maxLength(2000))),
  path: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(1024))),
  staged: v.optional(v.boolean()),
  remoteUrl: v.optional(v.pipe(v.string(), v.maxLength(2048))),
  branch: v.optional(v.pipe(v.string(), v.regex(/\S/), v.maxLength(255))),
  force: v.optional(v.boolean()),
});

type GitOperation = Omit<v.InferOutput<typeof gitOperationSchema>, "action"> & {
  projectId: string;
  action: v.InferOutput<typeof gitOperationSchema>["action"] | "status";
  userId?: string;
  authorName?: string;
  authorEmail?: string;
};

/** Runs Git on the live project: what collaborators see is the working tree. */
export async function runGitOperation(
  { db, auth, s3: sources }: Services,
  opts: GitOperation,
) {
  const { projectId, action } = opts;
  const stored = await checkpointDrafts(db, projectId);
  if (!stored.ok) throw new Error(stored.error);

  const reads = action === "status" || action === "diff";
  const dir = await mkdtemp(join(tmpdir(), "texfolia-git-"));
  const written: WrittenFile[] = [];
  let result;
  try {
    result = await withProjectObjects(db, projectId, async (tx) => {
      if (!reads)
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`git:${projectId}`}, 0))`,
        );
      return executeGitOperation(tx, auth, sources, dir, opts, written);
    });
  } catch (error) {
    await discardWritten(db, projectId, written);
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  if (reads) return result;

  // People may have typed while Git ran. Their edits merge with its files.
  const conflicts = await reconcileDocuments(
    projectId,
    written.filter(({ kind }) => kind === "text"),
  );
  await collectGarbage(db, sources, projectId);
  await announce(projectId, "project-changed");
  if (!conflicts.length) return result;
  return {
    ...result,
    note: `Edits made during this operation conflict in ${conflicts.join(", ")}. Open each file to choose which text to keep.`,
  };
}

/** Queues files whose rows were rolled back. Those still in use are kept. */
async function discardWritten(
  db: Db,
  projectId: string,
  written: WrittenFile[],
) {
  if (!written.length) return;
  const [owner] = await db
    .select({ organizationId: project.organizationId })
    .from(project)
    .where(eq(project.id, projectId));
  if (owner)
    await discardObjects(db, {
      ...owner,
      projectId,
      bucket: "sources",
      keys: written.map(({ objectKey }) => objectKey),
    });
}

async function executeGitOperation(
  db: Db | Transaction,
  auth: Auth,
  sources: S3Client,
  dir: string,
  opts: GitOperation,
  written: WrittenFile[],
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
  await loadGitFs(
    sources,
    dir,
    opts.projectId,
    defaultBranch,
    repo.gitObjectKey,
  );
  const remoteUrl = repo.gitUrl;
  const gitOptions = { fs, dir };
  const author = {
    name: opts.authorName || "Texfolia User",
    email: opts.authorEmail || "user@texfolia.com",
  };
  if (opts.action === "link") {
    if (remoteUrl) throw new Error("Unlink the current remote first.");
    const { url } = parseGitRemote(opts.remoteUrl ?? "");
    const credentials = await gitRemoteAuth(db, auth, opts.userId, url);
    await git.addRemote({ ...gitOptions, remote: "origin", url, force: true });
    const refs = await git.listServerRefs({
      http,
      url,
      prefix: "refs/heads/",
      ...credentials,
    });
    if (refs.length)
      await git.fetch({
        ...gitOptions,
        http,
        remote: "origin",
        ...credentials,
      });
    await saveGitFs(sources, opts.projectId, dir);
    await db
      .update(project)
      .set({ gitUrl: url, gitObjectKey: gitBundleObjectKey(opts.projectId) })
      .where(eq(project.id, opts.projectId));
    return { ok: true, message: "Repository linked." };
  }

  if (opts.action === "unlink") {
    if (remoteUrl) {
      await git.deleteRemote({ ...gitOptions, remote: "origin" });
      await saveGitFs(sources, opts.projectId, dir);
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
    await writeProjectWorktreeToFs(db, sources, opts.projectId, dir);
    const branch = (await git.currentBranch({ fs, dir })) || defaultBranch;
    const branches = await git.listBranches({ fs, dir });
    if (!branches.includes(branch)) branches.push(branch);
    const remoteBranches = remoteUrl
      ? (await git.listBranches({ ...gitOptions, remote: "origin" })).filter(
          (name) => name !== "HEAD" && !branches.includes(name),
        )
      : [];
    const matrix = await git.statusMatrix({ fs, dir });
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
      const worktree = await listFiles(dir, { worktree: true });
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
          isBinaryName(path) || oldBytes.includes(0) || newBytes.includes(0)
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
    const log = await git.log({ fs, dir, depth: 20 }).catch(() => []);
    return {
      ok: true,
      branch,
      branches,
      remoteBranches,
      remoteUrl,
      merge: await readMerge(dir),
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
    await writeProjectWorktreeToFs(db, sources, opts.projectId, dir);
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
      const merge = await readMerge(dir);
      if (merge && opts.action === "unstage") {
        throw new Error("Finish or abort the merge before unstaging files.");
      }
      if (merge?.paths.includes(filepath)) {
        if (workdir) {
          const bytes = await readFile(join(dir, filepath));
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
        await writeFile(join(dir, mergeState), JSON.stringify(merge));
      }
      await saveGitFs(sources, opts.projectId, dir);
      return { ok: true };
    }
    const merge = await readMerge(dir);
    if (merge?.paths.length)
      throw new Error(
        "Resolve and stage each conflicted file before committing.",
      );
    if (!merge && !matrix.some(([, head, , stage]) => head !== stage)) {
      throw new Error("Stage at least one change before committing.");
    }
    const sha = await git.commit({
      fs,
      dir,
      message: opts.message?.trim() || "Update project files",
      author,
      parent: merge?.parents,
    });
    if (merge) await unlink(join(dir, mergeState));
    const branch = (await git.currentBranch({ fs, dir })) || defaultBranch;
    await saveGitFs(sources, opts.projectId, dir);
    return { ok: true, sha: sha.slice(0, 10), branch };
  }

  if (opts.action === "createBranch") {
    if (await readMerge(dir))
      throw new Error("Finish or abort the merge before changing branches.");
    const next = opts.branch?.trim();
    if (!next || !validBranchName(next)) throw new Error("Invalid branch name");
    const hasCommits =
      (await git.log({ fs, dir, depth: 1 }).catch(() => [])).length > 0;
    if (hasCommits) {
      await git.branch({ fs, dir, ref: next, checkout: true });
    } else {
      await git.init({ fs, dir, defaultBranch: next });
    }
    await saveGitFs(sources, opts.projectId, dir);
    await db
      .update(project)
      .set({ gitBranch: next })
      .where(eq(project.id, opts.projectId));
    const branches = await git.listBranches({ fs, dir });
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
      dir,
    );
    await requireCleanWorktree(gitOptions);
    await git.checkout({ ...gitOptions, ref: next });
    await syncWorktreeToProject(
      db,
      sources,
      opts.projectId,
      await listFiles(dir, { worktree: true }),
      written,
      snapshot,
    );
    await saveGitFs(sources, opts.projectId, dir);
    await db
      .update(project)
      .set({ gitBranch: next })
      .where(eq(project.id, opts.projectId));
    return { ok: true, branch: next };
  }

  if (opts.action === "deleteBranch") {
    const name = opts.branch?.trim();
    const branches = await git.listBranches(gitOptions);
    if (!name || !branches.includes(name))
      throw new Error(`No branch named ${name ?? ""}.`);
    if (name === ((await git.currentBranch(gitOptions)) || defaultBranch))
      throw new Error("Switch to another branch before deleting this one.");
    if (!opts.force && !(await isMerged(gitOptions, name)))
      return {
        ok: false,
        branch: name,
        unmerged: true,
        message: `${name} has commits that are on no other branch. Deleting it loses them.`,
      };
    await git.deleteBranch({ ...gitOptions, ref: name });
    await saveGitFs(sources, opts.projectId, dir);
    return { ok: true, message: `Deleted ${name}.` };
  }

  if (opts.action === "abortMerge") {
    const merge = await readMerge(dir);
    if (!merge) throw new Error("There is no merge to abort.");
    const snapshot = await writeProjectWorktreeToFs(
      db,
      sources,
      opts.projectId,
      dir,
    );
    const [ours, theirs] = merge.parents;
    // Edits to files that the merge did not touch are not part of it.
    for (const { filepath, blob } of await changedFiles(
      gitOptions,
      ours,
      theirs,
    )) {
      const target = join(dir, filepath);
      if (blob) {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, blob);
      } else {
        await rm(target, { force: true });
      }
      await git.resetIndex({ ...gitOptions, filepath, ref: ours });
    }
    await unlink(join(dir, mergeState));
    await syncWorktreeToProject(
      db,
      sources,
      opts.projectId,
      await listFiles(dir, { worktree: true }),
      written,
      snapshot,
    );
    await saveGitFs(sources, opts.projectId, dir);
    return { ok: true, message: "Merge aborted." };
  }

  if (opts.action === "fetch" && remoteUrl) {
    const credentials = await gitRemoteAuth(db, auth, opts.userId, remoteUrl);
    await git.fetch({
      ...gitOptions,
      http,
      remote: "origin",
      // Branches that were deleted on the remote are no longer offered.
      prune: true,
      ...credentials,
    });
    await saveGitFs(sources, opts.projectId, dir);
    return { ok: true, message: "Fetched origin." };
  }

  if (opts.action === "pull" && remoteUrl) {
    const credentials = await gitRemoteAuth(db, auth, opts.userId, remoteUrl);
    const snapshot = await writeProjectWorktreeToFs(
      db,
      sources,
      opts.projectId,
      dir,
    );
    await requireCleanWorktree(gitOptions);
    const branch = (await git.currentBranch(gitOptions)) || defaultBranch;
    const fetched = await git.fetch({
      ...gitOptions,
      http,
      ref: branch,
      remote: "origin",
      ...credentials,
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
        await stageMerged(gitOptions, head, fetched.fetchHead, merge.paths);
        await writeFile(join(dir, mergeState), JSON.stringify(merge));
      }
    }
    await syncWorktreeToProject(
      db,
      sources,
      opts.projectId,
      await listFiles(dir, { worktree: true }),
      written,
      snapshot,
    );
    await saveGitFs(sources, opts.projectId, dir);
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
    const credentials = await gitRemoteAuth(db, auth, opts.userId, remoteUrl);
    const branch = (await git.currentBranch({ fs, dir })) || defaultBranch;
    try {
      const result = await git.push({
        fs,
        http,
        dir,
        remote: "origin",
        ref: branch,
        ...credentials,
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

/** Whether another branch, local or on the remote, has all of its commits. */
async function isMerged(opts: { fs: typeof fs; dir: string }, branch: string) {
  const ancestor = await git.resolveRef({
    ...opts,
    ref: `refs/heads/${branch}`,
  });
  const refs = [
    ...(await git.listBranches(opts))
      .filter((name) => name !== branch)
      .map((name) => `refs/heads/${name}`),
    ...(await git.listBranches({ ...opts, remote: "origin" }))
      .filter((name) => name !== "HEAD")
      .map((name) => `refs/remotes/origin/${name}`),
  ];
  for (const ref of refs) {
    const oid = await git.resolveRef({ ...opts, ref }).catch(() => null);
    if (!oid) continue;
    if (
      oid === ancestor ||
      (await git.isDescendent({ ...opts, oid, ancestor, depth: -1 }))
    )
      return true;
  }
  return false;
}

/** The files that differ between two commits, as the first one has them. */
async function changedFiles(
  opts: { fs: typeof fs; dir: string },
  from: string,
  to: string,
): Promise<{ filepath: string; blob?: Uint8Array }[]> {
  return git.walk({
    ...opts,
    trees: [git.TREE({ ref: from }), git.TREE({ ref: to })],
    map: async (filepath, [before, after]) => {
      const [kind, other] = [await before?.type(), await after?.type()];
      if (kind !== "blob" && other !== "blob") return undefined;
      if ((await before?.oid()) === (await after?.oid())) return undefined;
      return {
        filepath,
        blob: kind === "blob" ? await before!.content() : undefined,
      };
    },
  });
}

/**
 * isomorphic-git writes the files that merged without a conflict, but does not
 * stage them or delete the ones the remote deleted. The merge commit would undo
 * those changes.
 */
async function stageMerged(
  opts: { fs: typeof fs; dir: string },
  ours: string,
  theirs: string,
  conflicts: string[],
) {
  const [base] = await git.findMergeBase({ ...opts, oids: [ours, theirs] });
  const known = new Set(
    base ? await git.listFiles({ ...opts, ref: base }) : [],
  );
  const kept = new Set(await git.listFiles({ ...opts, ref: theirs }));
  for (const { filepath } of await changedFiles(opts, ours, theirs)) {
    if (conflicts.includes(filepath)) continue;
    if (known.has(filepath) && !kept.has(filepath)) {
      await rm(join(opts.dir, filepath), { force: true });
      await git.remove({ ...opts, filepath });
    } else if (fs.existsSync(join(opts.dir, filepath)))
      await git.add({ ...opts, filepath });
  }
}

async function readMerge(
  dir: string,
): Promise<{ paths: string[]; parents: [string, string] } | null> {
  const payload = await readFile(join(dir, mergeState), "utf8").catch(
    () => null,
  );
  return payload ? JSON.parse(payload) : null;
}

async function requireCleanWorktree(opts: { fs: typeof fs; dir: string }) {
  if (await readMerge(opts.dir))
    throw new Error(
      "Finish or abort the merge before changing the working tree.",
    );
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
  { db, auth, s3: sources }: Services,
  opts: {
    projectId: string;
    remoteUrl: string;
    branch?: string;
    userId?: string;
  },
) {
  if (opts.branch && !validBranchName(opts.branch))
    throw new Error("Invalid branch name");
  const dir = await mkdtemp(join(tmpdir(), "texfolia-git-"));
  try {
    await git.clone({
      fs,
      http,
      dir,
      url: parseGitRemote(opts.remoteUrl).url,
      ...(opts.branch ? { ref: opts.branch } : {}),
      ...(await gitRemoteAuth(db, auth, opts.userId, opts.remoteUrl)),
    });
    const branch =
      (await git.currentBranch({ fs, dir })) || opts.branch || "main";
    const files = await listFiles(dir, { worktree: true });
    await syncWorktreeToProject(db, sources, opts.projectId, files, []);
    await saveGitFs(sources, opts.projectId, dir);
    await db
      .update(project)
      .set({ gitUrl: opts.remoteUrl, gitBranch: branch })
      .where(eq(project.id, opts.projectId));
    return { branch, fileCount: files.size };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
