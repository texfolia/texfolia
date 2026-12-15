import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import * as git from "isomorphic-git";
import * as v from "valibot";

import type { Db } from "~/db";
import { account, project, collaborationRoom, projectNode } from "~/db/schema";
import { projectPlan } from "~/features/billing/entitlements";
import type { ProductPlan } from "~/features/billing/plans";
import {
  ownerScope,
  trackStorageChange,
} from "~/features/billing/prepaid.server";
import {
  isProjectManager,
  lockProject,
  type ProjectAccessRequest,
  type ProjectTransaction,
} from "~/features/projects/access";
import { projectPaths } from "~/features/projects/paths";
import { ByteBudget } from "~/lib/map-limit";
import { sourceHashFromKey } from "~/lib/storage";
import {
  checkProjectFileCount,
  checkSourceFileSize,
  checkSourceProjectSize,
  commitSources,
  prepareSourceBytes,
  type SourceBucket,
  sourceBytesInFlight,
  sourceConcurrency,
  type SourceUpload,
  storeSource,
} from "~/lib/storage/server";

import { saveArchive } from "./archive";
import { gitProvider, gitProviders, hasRepositoryAccess } from "./providers";
import { type GitNode, replaceFiles, type StoredSource } from "./replace-files";
import { type GitFile, gitHttp, GitRepository } from "./repository";
import {
  type GitAction,
  type GitProvider,
  gitRemoteSchema,
  type GitResult,
} from "./schema";

/** Which Git platforms a user has connected with repository access. */
export async function gitAccounts({ db, userId }: { db: Db; userId: string }) {
  const accounts = await db
    .select({ provider: account.providerId, scope: account.scope })
    .from(account)
    .where(eq(account.userId, userId));
  return Object.fromEntries(
    gitProviders.map(({ id }) => [
      id,
      accounts.some(
        (a) => a.provider === id && hasRepositoryAccess(id, a.scope),
      ),
    ]),
  ) as Record<GitProvider, boolean>;
}

/**
 * The user's linked OAuth account for a platform. Throws unless it grants
 * repository access. The app exchanges it for an access token.
 */
async function gitAccount({
  db,
  userId,
  provider,
}: {
  db: Db;
  userId: string;
  provider: GitProvider;
}) {
  const [linked] = await db
    .select()
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, provider)));
  if (!linked || !hasRepositoryAccess(provider, linked.scope))
    throw new Error(
      `Connect ${gitProvider(provider).label} repository access first.`,
    );
  return linked;
}

/** Returns an OAuth access token for the user's account on `provider`. */
type GitAccessToken = (request: {
  db: Db;
  userId: string;
  provider: GitProvider;
}) => Promise<string>;

const defaultAccessToken: GitAccessToken = async ({ db, userId, provider }) => {
  const [{ createAuth }, linked] = await Promise.all([
    import("~/lib/auth/auth"),
    gitAccount({ db, userId, provider }),
  ]);
  const token = await createAuth(db).api.getAccessToken({
    body: { accountId: linked.id, userId },
  });
  return token.accessToken;
};

async function readNodes(tx: ProjectTransaction, projectId: string) {
  return tx
    .select()
    .from(projectNode)
    .where(
      and(eq(projectNode.projectId, projectId), isNull(projectNode.deletedAt)),
    );
}

// Node identity, placement and content version; any change means a concurrent edit.
function nodeVersions(nodes: GitNode[]) {
  return JSON.stringify(
    nodes
      .map((node) => [
        node.id,
        node.parentId,
        node.name,
        node.kind,
        node.objectKey,
        node.updatedAt.getTime(),
      ])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  );
}

class MissingObjectError extends Error {}

type ProjectFile = GitFile & { source: StoredSource };

function sourceHash(objectKey: string | null) {
  return sourceHashFromKey(objectKey) ?? "";
}

// The project's files as a working tree, read from R2 one at a time and only
// when Git needs them. `blobs` names the Git blob of sources already hashed.
function projectFiles(
  bucket: Pick<SourceBucket, "get">,
  nodes: GitNode[],
  blobs: ReadonlyMap<string, string>,
) {
  const paths = projectPaths(nodes);
  const files = new Map<string, ProjectFile>();
  for (const { id, kind, objectKey, sizeBytes } of nodes) {
    const path = paths.get(id);
    if (!path || kind === "folder") continue;
    files.set(path, {
      oid: blobs.get(sourceHash(objectKey)),
      sizeBytes: Number(sizeBytes),
      source: { objectKey, sizeBytes, kind },
      async read() {
        if (!objectKey) return new Uint8Array();
        const object = await bucket.get(objectKey);
        if (!object)
          throw new MissingObjectError("Saved project source is missing.");
        return new Uint8Array(await object.arrayBuffer());
      },
    });
  }
  return files;
}

function sourceKind(bytes: Uint8Array) {
  if (bytes.includes(0)) return "binary";
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return "text";
  } catch {
    return "binary";
  }
}

// Finds or stores the content of every file in the working tree. Files and blobs
// that the project already has are not read, and objects that live nodes use are
// not stored again; `live` holds their keys.
async function storeFiles({
  db,
  bucket,
  projectId,
  repo,
  plan,
  current,
  live,
}: {
  db: Db;
  bucket: SourceBucket;
  projectId: string;
  repo: GitRepository;
  plan: ProductPlan;
  /** The project's files, whose blobs a clean working tree knows. */
  current: ReadonlyMap<string, ProjectFile>;
  live: ReadonlySet<string | null>;
}) {
  const sources = new Map<string, StoredSource>();
  for (const { oid, source } of current.values())
    if (oid) sources.set(oid, source);
  const uploads = new Map<string, SourceUpload>();
  const files = new Map<string, StoredSource>();
  const budget = new ByteBudget({
    limit: sourceConcurrency,
    maxBytes: sourceBytesInFlight,
  });
  const writes: Promise<void>[] = [];
  let failure: { error: unknown } | undefined;
  let total = 0n;
  const previousTotal = [...current.values()].reduce(
    (sum, file) => sum + file.source.sizeBytes,
    0n,
  );
  try {
    for (const [path, file] of repo.files) {
      if (failure) break;
      const { oid, read } = file;
      const kept = current.get(path);
      let source =
        kept === file ? kept.source : oid ? sources.get(oid) : undefined;
      if (!source) {
        // Inflating is sequential anyway; only the writes run side by side.
        const bytes = await read();
        checkSourceFileSize(
          plan,
          BigInt(bytes.byteLength),
          kept?.source.sizeBytes,
        );
        const { objectKey, sizeBytes } = await prepareSourceBytes(
          projectId,
          bytes,
        );
        source = { objectKey, sizeBytes, kind: sourceKind(bytes) };
        if (!live.has(objectKey) && !uploads.has(objectKey)) {
          uploads.set(objectKey, {
            objectKey,
            sizeBytes,
            stored: true,
            bytes: read,
          });
          const release = await budget.acquire(bytes.byteLength);
          writes.push(
            storeSource({ db, bucket }, { projectId, objectKey, bytes })
              .catch((error: unknown) => {
                failure ??= { error };
              })
              .finally(release),
          );
        }
      }
      if (oid) sources.set(oid, source);
      checkSourceFileSize(plan, source.sizeBytes, kept?.source.sizeBytes);
      total += source.sizeBytes;
      checkSourceProjectSize(plan, total, previousTotal);
      files.set(path, source);
      checkProjectFileCount(files.size, current.size);
    }
    await Promise.all(writes);
    if (failure) throw failure.error;
    return { files, uploads: [...uploads.values()] };
  } catch (error) {
    // Uploads nothing commits are collected; see `storeSource`.
    await Promise.all(writes);
    throw error;
  }
}

type GitLink = { url: string; objectKey: string; branch: string | null };

/** The project's linked remote, or null when it has none. */
async function readLink(
  tx: Pick<Db, "select">,
  projectId: string,
): Promise<GitLink | null> {
  const [row] = await tx
    .select({
      url: project.gitUrl,
      objectKey: project.gitObjectKey,
      branch: project.gitBranch,
    })
    .from(project)
    .where(eq(project.id, projectId));
  return row?.url && row.objectKey
    ? { url: row.url, objectKey: row.objectKey, branch: row.branch }
    : null;
}

/** Links, updates, or (with null) unlinks the project's remote. */
async function saveLink(
  tx: Pick<Db, "update">,
  projectId: string,
  link: GitLink | null,
) {
  await tx
    .update(project)
    .set({
      gitUrl: link?.url ?? null,
      gitObjectKey: link?.objectKey ?? null,
      gitBranch: link?.branch ?? null,
      // A Git change is not an edit; the project list keeps its order.
      updatedAt: sql`${project.updatedAt}`,
    })
    .where(eq(project.id, projectId));
}

async function requireRemoteManager(
  tx: ProjectTransaction,
  found: { organizationId: string | null; ownerId: string | null },
  userId: string,
) {
  if (await isProjectManager(tx, found, userId)) return;
  throw new Error(
    found.organizationId
      ? "Only project owners and organization admins can link or unlink a remote."
      : "Only the project owner can link or unlink a remote.",
  );
}

// Status bar branch from the cached row; the full status restores the repository.
export async function gitBranch({
  db,
  lock = lockProject,
  projectId,
  userId,
}: {
  db: Db;
  lock?: (request: ProjectAccessRequest) => ReturnType<typeof lockProject>;
  projectId: string;
  userId: string;
}) {
  return db.transaction(async (tx) => {
    await lock({ tx, projectId, userId, access: "read" });
    const [linked] = await tx
      .select({ branch: project.gitBranch })
      .from(project)
      .where(eq(project.id, projectId));
    return linked?.branch ?? null;
  });
}

export { gitVersion } from "~/features/projects/metadata.server";

const changedMessage =
  "The project changed while Git was syncing. Nothing was applied; try again.";

async function loadRepository(
  bucket: Pick<SourceBucket, "get">,
  objectKey: string,
) {
  const object = await bucket.get(objectKey);
  if (!object) throw new MissingObjectError("Saved git repository is missing.");
  return GitRepository.restore(object.body);
}

export async function runGit({
  db,
  bucket,
  lock = lockProject,
  accessToken = defaultAccessToken,
  projectId,
  user,
  action,
  exclusively = (apply) => apply(),
}: {
  db: Db;
  bucket: SourceBucket;
  lock?: (request: ProjectAccessRequest) => ReturnType<typeof lockProject>;
  accessToken?: GitAccessToken;
  /**
   * Runs the part of an action that rewrites files, holding off other edits and
   * saving accepted ones first. Never runs during a request to the Git host.
   */
  exclusively?: <T>(apply: () => Promise<T>) => Promise<T>;
  projectId: string;
  user: { id: string; name: string; email: string };
  action: GitAction;
}): Promise<GitResult> {
  const readOnly = action.kind === "status" || action.kind === "diff";
  const access = readOnly ? "read" : "write";
  const empty = {
    remote: null,
    branch: null,
    branches: [],
    changes: [],
    commits: [],
  };
  let host = "the host";
  const readSnapshot = () =>
    db.transaction(async (tx) => {
      const found = await lock({
        tx,
        projectId,
        userId: user.id,
        access,
      });
      if (action.kind === "link" || action.kind === "unlink")
        await requireRemoteManager(tx, found, user.id);
      if (action.kind === "unlink") {
        await saveLink(tx, projectId, null);
        return null;
      }
      const linked = await readLink(tx, projectId);
      if (!linked && readOnly) return null;
      const nodes = await readNodes(tx, projectId);
      return { linked, nodes, found };
    });
  type Snapshot = NonNullable<Awaited<ReturnType<typeof readSnapshot>>>;
  const runSnapshot = async ({ linked, nodes }: Snapshot) => {
    const connecting = action.kind === "link" || action.kind === "import";
    if (connecting && linked)
      throw new Error(
        "Unlink the current repository before connecting another.",
      );
    if (!connecting && !linked?.url) {
      if (readOnly) return { status: empty };
      throw new Error(
        "Link a repository first, or import one as a new project.",
      );
    }
    const remote = connecting
      ? action.remote
      : v.parse(gitRemoteSchema, linked!.url);
    host = gitProvider(remote.provider).label;
    const repo = linked
      ? await loadRepository(bucket, linked.objectKey)
      : new GitRepository();
    const blobs = await repo.sourceBlobs();
    let worktree =
      action.kind === "import"
        ? new Map<string, ProjectFile>()
        : projectFiles(bucket, nodes, blobs);
    repo.overlay(worktree);
    let http: git.HttpClient | undefined;
    if (
      remote &&
      (connecting ||
        action.kind === "push" ||
        action.kind === "pull" ||
        (action.kind === "checkout" &&
          !(await repo.hasLocalBranch(action.name))) ||
        action.kind === "fetch")
    )
      http = gitHttp(
        remote.url,
        await accessToken({ db, userId: user.id, provider: remote.provider }),
        gitProvider(remote.provider).tokenUsername,
      );
    const author = { name: user.name || "Texfolia user", email: user.email };
    // Saves the repository and, when pulling or switching branches, its files.
    // Applies only if nothing changed since the snapshot.
    const save = async (replacement?: Snapshot) => {
      const replaced = replacement?.nodes;
      const live = new Set(replaced?.map((node) => node.objectKey));
      const stored =
        replacement &&
        (await storeFiles({
          db,
          bucket,
          projectId,
          repo,
          plan: await projectPlan(db, replacement.found),
          current: worktree,
          live,
        }));
      repo.saveSourceBlobs(
        new Map(
          [...repo.files].flatMap(([path, { oid }]) => {
            const source = stored
              ? stored.files.get(path)
              : worktree.get(path)?.source;
            return oid && source?.objectKey
              ? [[sourceHash(source.objectKey), oid] as const]
              : [];
          }),
        ),
      );
      // Collection leaves recent clones alone until a row refers to them.
      const objectKey = `git/${projectId}/${crypto.randomUUID()}.bin`;
      await saveArchive(bucket, objectKey, repo.metadata());
      const values = {
        url: remote.url,
        objectKey,
        branch: await repo.currentBranch(),
      };
      const run = async (tx: ProjectTransaction) => {
        const found = await lock({
          tx,
          projectId,
          userId: user.id,
          access,
        });
        if (action.kind === "link")
          await requireRemoteManager(tx, found, user.id);
        const current = await readLink(tx, projectId);
        if (current?.objectKey !== linked?.objectKey)
          throw new Error(changedMessage);
        if (replaced && stored) {
          const latest = await readNodes(tx, projectId);
          if (nodeVersions(latest) !== nodeVersions(replaced))
            throw new Error(changedMessage);
          const plan = await projectPlan(tx, found);
          const previousFiles = projectFiles(bucket, latest, blobs);
          checkProjectFileCount(stored.files.size, previousFiles.size);
          let total = 0n;
          for (const [path, source] of stored.files) {
            checkSourceFileSize(
              plan,
              source.sizeBytes,
              previousFiles.get(path)?.source.sizeBytes,
            );
            total += source.sizeBytes;
          }
          checkSourceProjectSize(
            plan,
            total,
            latest.reduce((sum, node) => sum + node.sizeBytes, 0n),
          );
          await trackStorageChange(tx, ownerScope(found));
          await replaceFiles(tx, projectId, latest, stored.files);
        }
        await saveLink(tx, projectId, values);
        await tx
          .insert(collaborationRoom)
          .values({ projectId })
          .onConflictDoNothing();
      };
      // Files that live nodes already store stay stored until this commits.
      await commitSources({
        db,
        bucket,
        projectId,
        uploads: stored?.uploads ?? [],
        run,
      });
    };
    // Rewrites the project's files from the repository, as they are by now.
    const replace = (change: () => Promise<unknown>) =>
      exclusively(async () => {
        const latest = await readSnapshot();
        if (!latest || latest.linked?.objectKey !== linked?.objectKey)
          throw new Error(changedMessage);
        if (action.kind !== "import") {
          worktree = projectFiles(bucket, latest.nodes, blobs);
          repo.overlay(worktree);
        }
        await change();
        await save(latest);
      });
    if (action.kind === "link" && http && remote)
      await repo.requireEmptyRemote(remote.url, http);
    switch (action.kind) {
      case "import":
        if (http && remote) await repo.clone(remote.url, http);
        await replace(async () => {});
        break;
      case "pull":
        if (http) {
          await repo.requireClean();
          const fetched = await repo.fetchCurrent(http);
          await replace(() => repo.merge(fetched, author));
        }
        break;
      case "checkout": {
        const { name } = action;
        await repo.requireClean();
        if (http) await repo.fetchBranch(name, http);
        await replace(() => repo.switchBranch(name));
        break;
      }
      case "fetch":
        if (http && remote) await repo.remoteBranches(http, remote.url);
        await save();
        break;
      case "commit":
        await repo.commit(action.message, author);
        await save();
        break;
      case "push":
        if (http) await repo.push(http);
        await save();
        break;
      case "branch":
        await repo.branch(action.name);
        await save();
        break;
      case "link":
        await save();
        break;
      case "status":
      case "diff":
      case "unlink":
        break;
    }
    const status = await repo.status();
    return {
      status: { remote, ...status },
      ...(action.kind === "diff" ? { diff: await repo.diff() } : {}),
    };
  };
  try {
    // Short snapshot transaction: no R2 reads or Git host requests while the
    // project row is locked.
    const snapshot = await readSnapshot();
    if (!snapshot) return { status: empty };
    try {
      return await runSnapshot(snapshot);
    } catch (error) {
      if (!(error instanceof MissingObjectError)) throw error;
      // An object may have been retired and garbage-collected after the
      // snapshot lock was released. Re-check the DB before reporting corruption.
      const latest = await readSnapshot();
      const changed =
        latest?.linked?.objectKey !== snapshot.linked?.objectKey ||
        nodeVersions(latest?.nodes ?? []) !== nodeVersions(snapshot.nodes);
      if (!changed) throw error;
      if (!readOnly) throw new Error(changedMessage, { cause: error });
      return latest ? await runSnapshot(latest) : { status: empty };
    }
  } catch (error) {
    if (error instanceof git.Errors.MergeConflictError)
      throw new Error(
        `Pull has conflicts in: ${error.data.filepaths.join(", ")}. Your working tree is unchanged. Resolve the merge on ${host}, then pull again.`,
        { cause: error },
      );
    if (error instanceof git.Errors.PushRejectedError)
      throw new Error(
        "Push rejected because the remote branch changed. Pull before pushing again.",
        { cause: error },
      );
    throw error;
  }
}

// Long enough for any saved clone whose transaction has yet to commit.
const unreferencedMs = 60 * 60_000;

export async function collectGitObjects({
  db,
  bucket,
  uploadedBefore = new Date(Date.now() - unreferencedMs),
}: {
  db: Db;
  bucket: SourceBucket;
  uploadedBefore?: Date;
}) {
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: "git/", cursor, limit: 1000 });
    const objects = page.objects.flatMap(({ key, uploaded }) => {
      const id = /^git\/([0-9a-f-]{36})\//.exec(key)?.[1];
      return id && uploaded <= uploadedBefore ? [{ id, key }] : [];
    });
    // Every save has a new key, so one that nothing refers to by now never will
    // be, and no lock is needed. A project in the trash keeps its clone, so it can
    // be restored.
    const kept = new Set(
      objects.length
        ? (
            await db
              .select({ objectKey: project.gitObjectKey })
              .from(project)
              .where(
                inArray(project.id, [...new Set(objects.map(({ id }) => id))]),
              )
          ).map((linked) => linked.objectKey)
        : [],
    );
    const garbage = objects.filter(({ key }) => !kept.has(key));
    if (garbage.length) await bucket.delete(garbage.map(({ key }) => key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}
