import fs from "node:fs";
import { readFile, rm, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import git from "isomorphic-git";

const mergeState = ".git/texfolia-merge.json";

interface MergeState {
  /** The files whose conflicts nobody has resolved yet. */
  paths: string[];
  parents: [string, string];
}

export async function readMerge(dir: string): Promise<MergeState | null> {
  const payload = await readFile(join(dir, mergeState), "utf8").catch(
    () => null,
  );
  return payload ? JSON.parse(payload) : null;
}

export const writeMerge = (dir: string, merge: MergeState) =>
  writeFile(join(dir, mergeState), JSON.stringify(merge));

export const endMerge = (dir: string) => unlink(join(dir, mergeState));

/** The files that differ between two commits, as the first one has them. */
export async function changedFiles(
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
export async function stageMerged(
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
