import { mkdir, rm, writeFile } from "node:fs/promises";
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
  compareWorktree,
  type GitFile,
  requireCleanWorktree,
  syncWorktreeToProject,
  trackedFiles,
  writeWorktree,
} from "#lib/server/git/worktree.ts";
import {
  eachStored,
  type ProjectNodeWithPath,
} from "#lib/server/projects/tree.ts";
import { isBinaryName } from "#lib/server/projects/uploads.ts";

const syncWorktree = async (
  { db, sources, projectId, dir, written }: Repository,
  snapshot: ProjectNodeWithPath[],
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

const decoder = new TextDecoder();
const conflictMarker = /^(<{7}|={7}|>{7})(?: |$)/m;

function requireBranchName(branch?: string) {
  const name = branch?.trim();
  if (!name || !validBranchName(name)) throw new Error("Invalid branch name");
  return name;
}

/** The most commits looked at to compare a branch with its remote. */
const syncDepth = 100;

/** How far a branch and its remote are apart. Null before the first push. */
async function syncState(
  { gitOptions }: Repository,
  branch: string,
): Promise<{ ahead: number; behind: number } | null> {
  const [local, remote] = await Promise.all(
    [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`].map((ref) =>
      git.resolveRef({ ...gitOptions, ref }).catch(() => null),
    ),
  );
  if (!remote) return null;
  if (local === remote) return { ahead: 0, behind: 0 };
  const [ours, theirs] = await Promise.all(
    [local, remote].map(async (ref) => {
      if (!ref) return [];
      const log = await git
        .log({ ...gitOptions, ref, depth: syncDepth })
        .catch(() => []);
      return log.map(({ oid }) => oid);
    }),
  );
  const missing = (from: string[] = [], to: string[] = []) => {
    const known = new Set(to);
    return from.filter((oid) => !known.has(oid)).length;
  };
  return { ahead: missing(ours, theirs), behind: missing(theirs, ours) };
}

async function status(repo: Repository) {
  const { dir, gitOptions, remoteUrl } = repo;
  const { files } = await compareWorktree(repo, { live: true });
  const branch = await currentBranch(repo);
  const branches = await git.listBranches(gitOptions);
  if (!branches.includes(branch)) branches.push(branch);
  const remoteBranches = remoteUrl
    ? (await git.listBranches({ ...gitOptions, remote: "origin" })).filter(
        (name) => name !== "HEAD" && !branches.includes(name),
      )
    : [];
  const log = await git.log({ ...gitOptions, depth: 20 }).catch(() => []);
  return {
    ok: true,
    branch,
    branches,
    remoteBranches,
    remoteUrl,
    sync: remoteUrl ? await syncState(repo, branch) : null,
    merge: await readMerge(dir),
    changes: files.flatMap(({ path, head, stage, work, ignored }) => {
      const staged = stage !== head;
      const unstaged = stage !== work;
      if (ignored || (!staged && !unstaged)) return [];
      return [
        {
          path,
          staged,
          unstaged,
          status: !head ? "added" : work === undefined ? "deleted" : "modified",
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
  const { gitOptions } = repo;
  const { files } = await compareWorktree(repo, { live: true });
  const targetOf = ({ stage, work }: GitFile) => (staged ? stage : work);
  const changed = files.filter(
    (file) =>
      !file.ignored &&
      file.head !== targetOf(file) &&
      (!only || only === file.path),
  );
  const read = async (oid?: string) =>
    oid ? (await git.readBlob({ ...gitOptions, oid })).blob : new Uint8Array();
  const patches = new Map<string, string>();
  await eachStored(changed, async (file) => {
    const { path, head } = file;
    const oldBytes = await read(head);
    const newBytes = await (staged ? read(file.stage) : file.read());
    patches.set(
      path,
      isBinaryName(path) || oldBytes.includes(0) || newBytes.includes(0)
        ? `Binary file changed: ${path}\n`
        : createTwoFilesPatch(
            head ? `a/${path}` : "/dev/null",
            targetOf(file) === undefined ? "/dev/null" : `b/${path}`,
            decoder.decode(oldBytes),
            decoder.decode(newBytes),
          ),
    );
  });
  return {
    ok: true,
    diff: changed.map(({ path }) => patches.get(path)).join("\n"),
  };
}

async function findFiles(repo: Repository, paths: (string | undefined)[]) {
  const { files } = await compareWorktree(repo);
  const byPath = new Map(files.map((file) => [file.path, file]));
  return paths.map((path = "") => {
    const file = byPath.get(path);
    if (!file || file.ignored) throw new Error("File has no Git changes.");
    return file;
  });
}

async function stage(
  repo: Repository,
  { path, paths = [path] }: { path?: string; paths?: (string | undefined)[] },
) {
  const { dir, gitOptions } = repo;
  const files = await findFiles(repo, paths);
  const merge = await readMerge(dir);
  const conflicts = new Set(merge?.paths);
  for (const file of files)
    if (
      conflicts.has(file.path) &&
      conflictMarker.test(decoder.decode(await file.read()))
    )
      throw new Error(
        `Resolve the conflict markers in ${file.path} before staging it.`,
      );
  // The index still has every side of a conflict, even one that equals the file.
  const changed = files.filter(
    ({ path, work, stage }) => conflicts.has(path) || work !== stage,
  );
  await writeWorktree(dir, changed);
  const pathsOf = (deleted: boolean) =>
    changed.flatMap(({ path, work }) =>
      (work === undefined) === deleted ? [path] : [],
    );
  await git.add({ ...gitOptions, filepath: pathsOf(false) });
  await git.remove({ ...gitOptions, filepath: pathsOf(true) });
  if (merge) {
    const resolved = new Set(files.map(({ path }) => path));
    await writeMerge(dir, {
      ...merge,
      paths: merge.paths.filter((path) => !resolved.has(path)),
    });
  }
  await save(repo);
  return { ok: true };
}

async function unstage(
  repo: Repository,
  { path, paths = [path] }: { path?: string; paths?: (string | undefined)[] },
) {
  const { dir, gitOptions } = repo;
  const files = await findFiles(repo, paths);
  if (await readMerge(dir))
    throw new Error("Finish or abort the merge before unstaging files.");
  for (const { path: filepath, head, stage } of files) {
    if (!head) await git.remove({ ...gitOptions, filepath });
    else if (head !== stage) await git.resetIndex({ ...gitOptions, filepath });
  }
  await save(repo);
  return { ok: true };
}

async function commit(repo: Repository, { message }: { message?: string }) {
  const { dir, gitOptions, author } = repo;
  const merge = await readMerge(dir);
  if (merge?.paths.length)
    throw new Error(
      "Resolve and stage each conflicted file before committing.",
    );
  const tracked = await trackedFiles(gitOptions);
  if (!merge && ![...tracked.values()].some((f) => f.head !== f.stage))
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
  else
    // Without a commit there is no branch yet, only the name it will get.
    await git.writeRef({
      ...gitOptions,
      ref: "HEAD",
      value: `refs/heads/${next}`,
      symbolic: true,
      force: true,
    });
  await save(repo);
  await updateProject(repo, { gitBranch: next });
  const branches = await git.listBranches(gitOptions);
  if (!branches.includes(next)) branches.push(next);
  return { ok: true, branch: next, branches };
}

async function switchBranch(repo: Repository, { branch }: { branch?: string }) {
  const { dir, gitOptions } = repo;
  const next = requireBranchName(branch);
  const { nodes, files } = await compareWorktree(repo);
  await requireCleanWorktree(dir, files);
  await writeWorktree(dir, files);
  await git.checkout({ ...gitOptions, ref: next });
  await syncWorktree(repo, nodes);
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
  const { nodes, files } = await compareWorktree(repo);
  await writeWorktree(dir, files);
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
  await syncWorktree(repo, nodes);
  await save(repo);
  return { ok: true, message: "Merge aborted." };
}

async function link(repo: Repository, { remoteUrl }: { remoteUrl?: string }) {
  await save(repo);
  await updateProject(repo, {
    gitUrl: parseGitRemote(remoteUrl ?? "").url,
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
  await save(repo);
  return { ok: true, message: "Fetched origin." };
}

async function pull(repo: Repository) {
  const { dir, gitOptions, author } = repo;
  const { nodes, files } = await compareWorktree(repo);
  await requireCleanWorktree(dir, files);
  const branch = await currentBranch(repo);
  const fetchHead = await git.resolveRef({
    ...gitOptions,
    ref: `refs/remotes/origin/${branch}`,
  });
  const head = await git
    .resolveRef({ ...gitOptions, ref: "HEAD" })
    .catch(() => null);
  await writeWorktree(dir, files);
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
      const { alreadyMerged } = await git.merge({
        ...gitOptions,
        ours: branch,
        theirs: `origin/${branch}`,
        author,
        abortOnConflict: false,
      });
      if (!alreadyMerged)
        await git.checkout({ ...gitOptions, ref: branch, force: true });
    } catch (err) {
      if (!(err instanceof git.Errors.MergeConflictError)) throw err;
      conflict = true;
      const paths = err.data.filepaths;
      await stageMerged(gitOptions, head, fetchHead, paths);
      await writeMerge(dir, { parents: [head, fetchHead], paths });
    }
  }
  await syncWorktree(repo, nodes);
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
    return ok
      ? { ok, branch, note: `Pushed ${branch} to origin.` }
      : { ok, branch, message: `Origin rejected the push of ${branch}.` };
  } catch (err) {
    return {
      ok: false,
      branch,
      message:
        err instanceof Error
          ? `Remote push failed: ${err.message}`
          : "Remote push failed.",
    };
  }
}

/**
 * What an operation gets from the remote first. The remote can be slow, so this
 * works on a copy of the repository, while others can still use the project.
 */
export const remoteSteps = {
  async switchBranch(repo: Repository, { branch }: { branch?: string }) {
    const { gitOptions, remoteUrl } = repo;
    const ref = requireBranchName(branch);
    if (!remoteUrl || (await git.listBranches(gitOptions)).includes(ref))
      return;
    const oid = await git
      .resolveRef({ ...gitOptions, ref: `refs/remotes/origin/${ref}` })
      .catch(() => null);
    if (!oid) return;
    // A clone knows of every branch, but has the commits of only one.
    const known = await git
      .readCommit({ ...gitOptions, oid })
      .catch(() => null);
    if (!known)
      await git.fetch({
        ...(await connectOrigin(repo)),
        ref,
        singleBranch: true,
      });
  },
  async link(repo: Repository, { remoteUrl }: { remoteUrl?: string }) {
    if (repo.remoteUrl) throw new Error("Unlink the current remote first.");
    const { url } = parseGitRemote(remoteUrl ?? "");
    const origin = await connectOrigin({ ...repo, remoteUrl: url });
    const refs = await git.listServerRefs({
      ...origin,
      url,
      prefix: "refs/heads/",
    });
    if (refs.length) await git.fetch(origin);
  },
  async fetch(repo: Repository) {
    await git.fetch({
      ...(await connectOrigin(repo)),
      // Branches that were deleted on the remote are no longer offered.
      prune: true,
    });
  },
  async pull(repo: Repository) {
    const origin = await connectOrigin(repo);
    const branch = await currentBranch(repo);
    const { fetchHead } = await git.fetch({ ...origin, ref: branch });
    if (!fetchHead) throw new Error(`No origin branch named ${branch}.`);
  },
};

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
