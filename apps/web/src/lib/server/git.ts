import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { eq, sql } from "drizzle-orm";
import git from "isomorphic-git";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import {
  announce,
  checkpointDrafts,
  reconcileDocuments,
} from "#lib/server/collaboration.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { project } from "#lib/server/db/schema.ts";
import { validBranchName } from "#lib/server/git/branches.ts";
import {
  gitBundleVersion,
  listFiles,
  saveGitFs,
} from "#lib/server/git/bundle.ts";
import {
  gitOperations,
  remoteSteps as gitRemoteSteps,
} from "#lib/server/git/operations.ts";
import { gitRemoteAuth, http, parseGitRemote } from "#lib/server/git/remote.ts";
import {
  currentBranch,
  openRepository,
  type Repository,
  save,
} from "#lib/server/git/repository.ts";
import type { WrittenFile } from "#lib/server/git/worktree.ts";
import {
  collectGarbage,
  discardObjects,
  withProjectObjects,
} from "#lib/server/projects/garbage.ts";
import { addProjectFiles } from "#lib/server/projects/tree.ts";
import { sourceContent } from "#lib/server/projects/uploads.ts";
import type { Services } from "#lib/server/services.ts";

const path = v.pipe(v.string(), v.minLength(1), v.maxLength(1024));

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
  path: v.optional(path),
  /** For `stage` and `unstage`, instead of `path`. */
  paths: v.optional(v.array(path)),
  staged: v.optional(v.boolean()),
  remoteUrl: v.optional(v.pipe(v.string(), v.maxLength(2048))),
  branch: v.optional(v.pipe(v.string(), v.regex(/\S/), v.maxLength(255))),
  force: v.optional(v.boolean()),
});

type GitAction = keyof typeof gitOperations;

interface GitOperation<Action extends GitAction> extends Omit<
  v.InferOutput<typeof gitOperationSchema>,
  "action"
> {
  projectId: string;
  action: Action;
  userId?: string;
  authorName?: string;
  authorEmail?: string;
}

/** What callers look for when they do not know which operation ran. */
interface GitReply {
  message?: string;
  note?: string;
  diff?: string;
  unmerged?: boolean;
}

type GitResults = {
  [Action in GitAction]: GitReply &
    Awaited<ReturnType<(typeof gitOperations)[Action]>>;
};

const operations: {
  [Action in GitAction]: (
    repo: Repository,
    opts: GitOperation<Action>,
  ) => Promise<GitResults[Action]>;
} = gitOperations;

const remoteSteps: {
  [Action in GitAction]?: (
    repo: Repository,
    opts: GitOperation<Action>,
  ) => Promise<void>;
} = gitRemoteSteps;

const MAX_ATTEMPTS = 3;

/** Runs Git on the live project: what collaborators see is the working tree. */
export async function runGitOperation<Action extends GitAction>(
  services: Services,
  opts: GitOperation<Action>,
): Promise<GitResults[Action]> {
  const { db, s3: sources } = services;
  const { projectId, action } = opts;
  const changesProject = !["status", "diff", "push"].includes(action);
  if (changesProject) await checkpointDrafts(db, projectId);

  let done: Awaited<ReturnType<typeof attempt<Action>>> = null;
  for (let tries = 0; !done; tries++) {
    if (tries === MAX_ATTEMPTS)
      throw new RequestError(
        409,
        "The repository kept changing while Git was running. Try again.",
      );
    done = await attempt(services, opts, changesProject);
  }
  const { result, written } = done;
  if (!changesProject) return result;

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

/**
 * Returns null, and leaves the project as it is, when someone changed the
 * repository while this operation waited for the remote.
 */
async function attempt<Action extends GitAction>(
  { db, auth, s3: sources }: Services,
  opts: GitOperation<Action>,
  changesProject: boolean,
) {
  const { projectId, action } = opts;
  const dir = await mkdtemp(join(tmpdir(), "texfolia-git-"));
  const written: WrittenFile[] = [];
  const open = (from: Db | Transaction) =>
    openRepository(from, auth, sources, dir, opts, written);
  const run = async (repo: Repository) => ({
    result: await operations[action](repo, opts),
    written,
  });
  try {
    if (action === "push") {
      const repo = await open(db);
      const done = await run(repo);
      if (done.result.ok)
        await recordPush({ db, auth, s3: sources }, opts, repo).catch(
          (error: unknown) =>
            console.error("Could not record what was pushed.", error),
        );
      return done;
    }
    const remoteStep = remoteSteps[action];
    const fetched = remoteStep && (await open(db));
    if (fetched) await remoteStep(fetched, opts);
    return await withProjectObjects(db, projectId, async (tx) => {
      if (changesProject) await lockGit(tx, projectId);
      if (!fetched) return run(await open(tx));
      const version = await gitBundleVersion(sources, projectId);
      return version === fetched.bundle.version
        ? run({ ...fetched, db: tx })
        : null;
    });
  } catch (error) {
    await discardWritten(db, projectId, written);
    throw error;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const lockGit = (tx: Transaction, projectId: string) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`git:${projectId}`}, 0))`,
  );

/**
 * Remembers where the remote's branch is now. A push works on a copy that is
 * not stored, because others can change the repository while the remote answers.
 */
async function recordPush(
  { db, auth, s3: sources }: Services,
  opts: { projectId: string; userId?: string },
  pushed: Repository,
) {
  const branch = await currentBranch(pushed);
  const value = await git.resolveRef({
    ...pushed.gitOptions,
    ref: `refs/heads/${branch}`,
  });
  const dir = await mkdtemp(join(tmpdir(), "texfolia-git-"));
  try {
    await withProjectObjects(db, opts.projectId, async (tx) => {
      await lockGit(tx, opts.projectId);
      const repo = await openRepository(tx, auth, sources, dir, opts, []);
      if (repo.remoteUrl !== pushed.remoteUrl) return;
      await git.writeRef({
        ...repo.gitOptions,
        ref: `refs/remotes/origin/${branch}`,
        value,
        force: true,
      });
      await save(repo);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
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
    const remote = {
      http,
      url: parseGitRemote(opts.remoteUrl).url,
      ...(await gitRemoteAuth(db, auth, opts.userId, opts.remoteUrl)),
    };
    // Merges and the history need every commit of the branch, so no `depth`.
    await git.clone({
      ...remote,
      fs,
      dir,
      singleBranch: true,
      ...(opts.branch ? { ref: opts.branch } : {}),
    });
    const branch =
      (await git.currentBranch({ fs, dir })) || opts.branch || "main";
    // The other branches are offered, and their commits fetched when needed.
    for (const { ref, oid } of await git.listServerRefs({
      ...remote,
      prefix: "refs/heads/",
    })) {
      const name = ref.slice("refs/heads/".length);
      if (name !== branch)
        await git.writeRef({
          fs,
          dir,
          ref: `refs/remotes/origin/${name}`,
          value: oid,
        });
    }
    const files = await listFiles(dir, { worktree: true });
    await addProjectFiles(
      db,
      sources,
      opts.projectId,
      Array.from(files, ([path, bytes]) => ({
        path,
        ...sourceContent(path, bytes),
      })),
      { fromGit: true },
    );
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
