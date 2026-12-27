import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { createTwoFilesPatch } from "diff";
import git from "isomorphic-git";

import { isMerged, validBranchName } from "#lib/server/git/branches.ts";
import { gitBundleObjectKey, listFiles } from "#lib/server/git/bundle.ts";
import {
  changedFiles,
  endMerge,
  readMerge,
  stageMerged,
  writeMerge,
} from "#lib/server/git/merge.ts";
import { gitRemoteAuth, http, parseGitRemote } from "#lib/server/git/remote.ts";
import {
  currentBranch,
  type Repository,
  save,
  updateProject,
} from "#lib/server/git/repository.ts";
import {
  requireCleanWorktree,
  syncWorktreeToProject,
  writeProjectWorktreeToFs,
} from "#lib/server/git/worktree.ts";
import { isBinaryName } from "#lib/server/projects/uploads.ts";

const writeWorktree = ({ db, sources, projectId, dir }: Repository) =>
  writeProjectWorktreeToFs(db, sources, projectId, dir);

const syncWorktree = async (
  { db, sources, projectId, dir, written }: Repository,
  snapshot: Awaited<ReturnType<typeof writeWorktree>>,
) =>
  syncWorktreeToProject(
    db,
    sources,
    projectId,
    await listFiles(dir, { worktree: true }),
    written,
    snapshot,
  );

/** Points origin at the linked remote, and signs in to it. */
async function connectOrigin({
  db,
  auth,
  gitOptions,
  remoteUrl,
  userId,
}: Repository) {
  if (!remoteUrl) throw new Error("Link a Git remote repository first.");
  const { url } = parseGitRemote(remoteUrl);
  await git.addRemote({ ...gitOptions, remote: "origin", url, force: true });
  return {
    ...gitOptions,
    http,
    remote: "origin",
    ...(await gitRemoteAuth(db, auth, userId, remoteUrl)),
  };
}

function requireBranchName(branch?: string) {
  const name = branch?.trim();
  if (!name || !validBranchName(name)) throw new Error("Invalid branch name");
  return name;
}

async function status(repo: Repository) {
  const { dir, gitOptions, remoteUrl } = repo;
  await writeWorktree(repo);
  const branch = await currentBranch(repo);
  const branches = await git.listBranches(gitOptions);
  if (!branches.includes(branch)) branches.push(branch);
  const remoteBranches = remoteUrl
    ? (await git.listBranches({ ...gitOptions, remote: "origin" })).filter(
        (name) => name !== "HEAD" && !branches.includes(name),
      )
    : [];
  const matrix = await git.statusMatrix(gitOptions);
  const log = await git.log({ ...gitOptions, depth: 20 }).catch(() => []);
  return {
    ok: true,
    branch,
    branches,
    remoteBranches,
    remoteUrl,
    merge: await readMerge(dir),
    changes: matrix.flatMap(([path, head, workdir, stage]) => {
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
    }),
    commits: log.map((c) => ({
      oid: c.oid,
      branch,
      message: c.commit.message.trim(),
      author: c.commit.author.name,
      createdAt: new Date(c.commit.author.timestamp * 1000).toISOString(),
    })),
  };
}

async function diff(
  repo: Repository,
  { path: only, staged }: { path?: string; staged?: boolean },
) {
  const { dir, gitOptions } = repo;
  await writeWorktree(repo);
  const matrix = await git.statusMatrix(gitOptions);
  const worktree = await listFiles(dir, { worktree: true });
  const decoder = new TextDecoder();
  const patches: string[] = [];
  for (const [path, head, workdir, stage] of matrix) {
    const target = staged ? stage : workdir;
    if (head === target || (only && only !== path)) continue;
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
      staged && target
        ? await git.walk({
            ...gitOptions,
            trees: [git.STAGE()],
            map: async (entryPath, [entry]) =>
              entryPath === path ? entry?.content() : undefined,
          })
        : [];
    const newBytes = staged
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

async function findChange(repo: Repository, path?: string) {
  await writeWorktree(repo);
  const matrix = await git.statusMatrix(repo.gitOptions);
  const row = matrix.find(([filepath]) => filepath === path);
  if (!row) throw new Error("File has no Git changes.");
  const [filepath, head, workdir] = row;
  return { filepath, head, workdir };
}

async function stage(repo: Repository, { path }: { path?: string }) {
  const { dir, gitOptions } = repo;
  const { filepath, workdir } = await findChange(repo, path);
  if (workdir) await git.add({ ...gitOptions, filepath });
  else await git.remove({ ...gitOptions, filepath });
  const merge = await readMerge(dir);
  if (merge?.paths.includes(filepath)) {
    if (
      workdir &&
      /^(<{7}|={7}|>{7})(?: |$)/m.test(
        await readFile(join(dir, filepath), "utf8"),
      )
    )
      throw new Error("Resolve the conflict markers before staging this file.");
    await writeMerge(dir, {
      ...merge,
      paths: merge.paths.filter((other) => other !== filepath),
    });
  }
  await save(repo);
  return { ok: true };
}

async function unstage(repo: Repository, { path }: { path?: string }) {
  const { dir, gitOptions } = repo;
  const { filepath, head } = await findChange(repo, path);
  if (await readMerge(dir))
    throw new Error("Finish or abort the merge before unstaging files.");
  if (head) await git.resetIndex({ ...gitOptions, filepath });
  else await git.remove({ ...gitOptions, filepath });
  await save(repo);
  return { ok: true };
}

async function commit(repo: Repository, { message }: { message?: string }) {
  const { dir, gitOptions, author } = repo;
  await writeWorktree(repo);
  const merge = await readMerge(dir);
  if (merge?.paths.length)
    throw new Error(
      "Resolve and stage each conflicted file before committing.",
    );
  const matrix = await git.statusMatrix(gitOptions);
  if (!merge && !matrix.some(([, head, , stage]) => head !== stage))
    throw new Error("Stage at least one change before committing.");
  const sha = await git.commit({
    ...gitOptions,
    message: message?.trim() || "Update project files",
    author,
    parent: merge?.parents,
  });
  if (merge) await endMerge(dir);
  await save(repo);
  return { ok: true, sha: sha.slice(0, 10), branch: await currentBranch(repo) };
}

async function createBranch(repo: Repository, { branch }: { branch?: string }) {
  const { dir, gitOptions } = repo;
  if (await readMerge(dir))
    throw new Error("Finish or abort the merge before changing branches.");
  const next = requireBranchName(branch);
  const [latest] = await git.log({ ...gitOptions, depth: 1 }).catch(() => []);
  if (latest) await git.branch({ ...gitOptions, ref: next, checkout: true });
  else await git.init({ ...gitOptions, defaultBranch: next });
  await save(repo);
  await updateProject(repo, { gitBranch: next });
  const branches = await git.listBranches(gitOptions);
  if (!branches.includes(next)) branches.push(next);
  return { ok: true, branch: next, branches };
}

async function switchBranch(repo: Repository, { branch }: { branch?: string }) {
  const { gitOptions } = repo;
  const next = requireBranchName(branch);
  const snapshot = await writeWorktree(repo);
  await requireCleanWorktree(gitOptions);
  await git.checkout({ ...gitOptions, ref: next });
  await syncWorktree(repo, snapshot);
  await save(repo);
  await updateProject(repo, { gitBranch: next });
  return { ok: true, branch: next };
}

async function deleteBranch(
  repo: Repository,
  { branch, force }: { branch?: string; force?: boolean },
) {
  const { gitOptions } = repo;
  const name = branch?.trim();
  if (!name || !(await git.listBranches(gitOptions)).includes(name))
    throw new Error(`No branch named ${name ?? ""}.`);
  if (name === (await currentBranch(repo)))
    throw new Error("Switch to another branch before deleting this one.");
  if (!force && !(await isMerged(gitOptions, name)))
    return {
      ok: false,
      branch: name,
      unmerged: true,
      message: `${name} has commits that are on no other branch. Deleting it loses them.`,
    };
  await git.deleteBranch({ ...gitOptions, ref: name });
  await save(repo);
  return { ok: true, message: `Deleted ${name}.` };
}

async function abortMerge(repo: Repository) {
  const { dir, gitOptions } = repo;
  const merge = await readMerge(dir);
  if (!merge) throw new Error("There is no merge to abort.");
  const snapshot = await writeWorktree(repo);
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
  await endMerge(dir);
  await syncWorktree(repo, snapshot);
  await save(repo);
  return { ok: true, message: "Merge aborted." };
}

async function link(repo: Repository, { remoteUrl }: { remoteUrl?: string }) {
  const { db, auth, gitOptions, userId } = repo;
  if (repo.remoteUrl) throw new Error("Unlink the current remote first.");
  const { url } = parseGitRemote(remoteUrl ?? "");
  const credentials = await gitRemoteAuth(db, auth, userId, url);
  await git.addRemote({ ...gitOptions, remote: "origin", url, force: true });
  const refs = await git.listServerRefs({
    http,
    url,
    prefix: "refs/heads/",
    ...credentials,
  });
  if (refs.length)
    await git.fetch({ ...gitOptions, http, remote: "origin", ...credentials });
  await save(repo);
  await updateProject(repo, {
    gitUrl: url,
    gitObjectKey: gitBundleObjectKey(repo.projectId),
  });
  return { ok: true, message: "Repository linked." };
}

async function unlink(repo: Repository) {
  if (repo.remoteUrl) {
    await git.deleteRemote({ ...repo.gitOptions, remote: "origin" });
    await save(repo);
    await updateProject(repo, { gitUrl: null, gitObjectKey: null });
  }
  return { ok: true, message: "Repository unlinked." };
}

async function fetch(repo: Repository) {
  await git.fetch({
    ...(await connectOrigin(repo)),
    // Branches that were deleted on the remote are no longer offered.
    prune: true,
  });
  await save(repo);
  return { ok: true, message: "Fetched origin." };
}

async function pull(repo: Repository) {
  const { dir, gitOptions, author } = repo;
  const origin = await connectOrigin(repo);
  const snapshot = await writeWorktree(repo);
  await requireCleanWorktree(gitOptions);
  const branch = await currentBranch(repo);
  const { fetchHead } = await git.fetch({ ...origin, ref: branch });
  if (!fetchHead) throw new Error(`No origin branch named ${branch}.`);
  const head = await git
    .resolveRef({ ...gitOptions, ref: "HEAD" })
    .catch(() => null);
  let conflict = false;
  if (!head) {
    await git.branch({
      ...gitOptions,
      ref: branch,
      object: fetchHead,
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
      const paths = err.data.filepaths;
      await stageMerged(gitOptions, head, fetchHead, paths);
      await writeMerge(dir, { parents: [head, fetchHead], paths });
    }
  }
  await syncWorktree(repo, snapshot);
  await save(repo);
  return {
    ok: true,
    branch,
    conflict,
    note: conflict
      ? "Resolve the marked files, stage them, then commit the merge."
      : `Pulled ${branch}.`,
  };
}

async function push(repo: Repository) {
  const origin = await connectOrigin(repo);
  const branch = await currentBranch(repo);
  try {
    const { ok } = await git.push({ ...origin, ref: branch });
    return {
      ok,
      branch,
      synced: ok,
      note: ok
        ? `Pushed ${branch} to origin.`
        : `Origin rejected the push of ${branch}.`,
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

export const gitOperations = {
  status,
  diff,
  stage,
  unstage,
  commit,
  createBranch,
  switchBranch,
  deleteBranch,
  abortMerge,
  link,
  unlink,
  fetch,
  pull,
  push,
};
