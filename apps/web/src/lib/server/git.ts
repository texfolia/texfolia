import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { eq, sql } from "drizzle-orm";
import git from "isomorphic-git";
import * as v from "valibot";

import {
  announce,
  checkpointDrafts,
  reconcileDocuments,
} from "#lib/server/collaboration.ts";
import type { Db } from "#lib/server/db/index.ts";
import { project } from "#lib/server/db/schema.ts";
import { validBranchName } from "#lib/server/git/branches.ts";
import { listFiles, saveGitFs } from "#lib/server/git/bundle.ts";
import { gitOperations } from "#lib/server/git/operations.ts";
import { gitRemoteAuth, http, parseGitRemote } from "#lib/server/git/remote.ts";
import { openRepository, type Repository } from "#lib/server/git/repository.ts";
import {
  syncWorktreeToProject,
  type WrittenFile,
} from "#lib/server/git/worktree.ts";
import {
  collectGarbage,
  discardObjects,
  withProjectObjects,
} from "#lib/server/projects/garbage.ts";
import type { Services } from "#lib/server/services.ts";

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

/** Runs Git on the live project: what collaborators see is the working tree. */
export async function runGitOperation<Action extends GitAction>(
  { db, auth, s3: sources }: Services,
  opts: GitOperation<Action>,
): Promise<GitResults[Action]> {
  const { projectId, action } = opts;
  const reads = action === "status" || action === "diff";
  if (!reads) await checkpointDrafts(db, projectId);

  const dir = await mkdtemp(join(tmpdir(), "texfolia-git-"));
  const written: WrittenFile[] = [];
  let result: GitResults[Action];
  try {
    result = await withProjectObjects(db, projectId, async (tx) => {
      if (!reads)
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`git:${projectId}`}, 0))`,
        );
      return operations[action](
        await openRepository(tx, auth, sources, dir, opts, written),
        opts,
      );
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
