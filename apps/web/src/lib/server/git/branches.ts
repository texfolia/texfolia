import type fs from "node:fs";

import git from "isomorphic-git";

export function validBranchName(name: string) {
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
export async function isMerged(
  opts: { fs: typeof fs; dir: string },
  branch: string,
) {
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
      // The commits of a remote branch may not be here yet.
      (await git
        .isDescendent({ ...opts, oid, ancestor, depth: -1 })
        .catch(() => false))
    )
      return true;
  }
  return false;
}
