import fs from "node:fs";

import type { S3Client } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import git from "isomorphic-git";

import type { Auth } from "#lib/server/auth.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { project } from "#lib/server/db/schema.ts";
import { loadGitFs, saveGitFs } from "#lib/server/git/bundle.ts";
import type { WrittenFile } from "#lib/server/git/worktree.ts";

/** A project's repository, unpacked in a temporary directory. */
export interface Repository {
  db: Db | Transaction;
  auth: Auth;
  sources: S3Client;
  projectId: string;
  dir: string;
  /** The cache spares Git from parsing its packs again for every object. */
  gitOptions: { fs: typeof fs; dir: string; cache: object };
  /** The hash of the stored bundle, if there is one. */
  bundleHash?: string;
  remoteUrl: string | null;
  defaultBranch: string;
  userId?: string;
  author: { name: string; email: string };
  written: WrittenFile[];
}

export async function openRepository(
  db: Db | Transaction,
  auth: Auth,
  sources: S3Client,
  dir: string,
  opts: {
    projectId: string;
    userId?: string;
    authorName?: string;
    authorEmail?: string;
  },
  written: WrittenFile[],
): Promise<Repository> {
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
  const bundleHash = await loadGitFs(
    sources,
    dir,
    opts.projectId,
    defaultBranch,
    repo.gitObjectKey,
  );
  return {
    db,
    auth,
    sources,
    projectId: opts.projectId,
    dir,
    gitOptions: { fs, dir, cache: {} },
    bundleHash,
    remoteUrl: repo.gitUrl,
    defaultBranch,
    userId: opts.userId,
    author: {
      name: opts.authorName || "Texfolia User",
      email: opts.authorEmail || "user@texfolia.com",
    },
    written,
  };
}

export const save = ({ sources, projectId, dir, bundleHash }: Repository) =>
  saveGitFs(sources, projectId, dir, bundleHash);

export const updateProject = (
  { db, projectId }: Repository,
  values: Partial<typeof project.$inferInsert>,
) => db.update(project).set(values).where(eq(project.id, projectId));

export const currentBranch = async ({
  gitOptions,
  defaultBranch,
}: Repository) => (await git.currentBranch(gitOptions)) || defaultBranch;
