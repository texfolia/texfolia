import * as v from "valibot";

import {
  gitHostsLabel,
  type GitProvider,
  gitProviderForHost,
} from "./providers";

export type { GitProvider } from "./providers";
// Git in Texfolia always works through a linked remote. The remote's URL is all
// that is stored; ./providers resolves the platform from it.
export const gitRemoteMessage = `Enter an HTTPS repository URL on ${gitHostsLabel}.`;
export const gitRemoteSchema = v.pipe(
  v.string(),
  v.url(gitRemoteMessage),
  v.rawTransform(({ dataset: { value }, addIssue, NEVER }) => {
    const url = new URL(value);
    const adapter = gitProviderForHost(url.hostname);
    const path = url.pathname.replace(/\.git\/?$/, "").replace(/\/$/, "");
    const segments = path.split("/").slice(1);
    if (
      !adapter ||
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/[\w.-]+(?:\/[\w.-]+)+$/.test(path) ||
      segments.some((p) => p === "." || p === "..") ||
      !adapter.isRepositoryPath(segments)
    ) {
      addIssue({ message: gitRemoteMessage });
      return NEVER;
    }
    const provider: GitProvider = adapter.id;
    return { provider, url: `https://${adapter.host}${path}.git` };
  }),
);
export const gitBranchSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.maxLength(200),
  v.check(
    (name) =>
      !name.startsWith("-") &&
      !name.startsWith("/") &&
      !name.endsWith("/") &&
      !name.endsWith(".") &&
      !name.includes("..") &&
      !name.includes("@{") &&
      name !== "@" &&
      // oxlint-disable-next-line no-control-regex -- Git ref names exclude control characters.
      !/[\s~^:?*[\\\u0000-\u001F\u007F]/.test(name) &&
      name
        .split("/")
        .every(
          (part) => part && !part.startsWith(".") && !part.endsWith(".lock"),
        ),
    "Enter a valid git branch name.",
  ),
);
export const gitActionSchema = v.variant("kind", [
  v.object({ kind: v.literal("status") }),
  v.object({ kind: v.literal("diff") }),
  v.object({ kind: v.literal("fetch") }),
  v.object({ kind: v.literal("link"), remote: gitRemoteSchema }),
  v.object({ kind: v.literal("import"), remote: gitRemoteSchema }),
  v.object({ kind: v.literal("unlink") }),
  v.object({
    kind: v.literal("commit"),
    message: v.pipe(
      v.string(),
      v.trim(),
      v.minLength(1, "Write a commit message."),
      v.maxLength(5000),
    ),
  }),
  v.object({ kind: v.literal("push") }),
  v.object({ kind: v.literal("pull") }),
  v.object({ kind: v.literal("branch"), name: gitBranchSchema }),
  v.object({ kind: v.literal("checkout"), name: gitBranchSchema }),
]);
export type GitAction = v.InferOutput<typeof gitActionSchema>;
export type GitStatus = {
  remote: { provider: GitProvider; url: string } | null;
  branch: string | null;
  branches: string[];
  changes: { path: string; status: "added" | "modified" | "deleted" }[];
  commits: {
    oid: string;
    message: string;
    author: string;
    timestamp: number;
  }[];
};
export type GitResult = { status: GitStatus; diff?: string };
