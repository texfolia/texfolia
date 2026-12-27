import fs from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";

import {
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { env } from "cloudflare:workers";
import git from "isomorphic-git";
import * as v from "valibot";

import { sha256Hex } from "#lib/server/projects/access.ts";

const bundleRoot = "/repo/";
const bundleSchema = v.record(v.string(), v.pipe(v.string(), v.base64()));

export function gitBundleObjectKey(projectId: string): string {
  return `projects/${projectId}/git/bundle.json`;
}

export async function listFiles(dir: string, { worktree = false } = {}) {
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

export async function loadGitFs(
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
      const body = await response.Body.transformToString();
      const bundle = v.parse(bundleSchema, JSON.parse(body));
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
      return await sha256Hex(body);
    } catch {
      throw new Error("This project’s Git working copy could not be read.");
    }
  }
  if (linkedKey) throw new Error("This project’s Git working copy is missing.");
  await git.init({ fs, dir, defaultBranch });
  return undefined;
}

/** Stores the repository, unless it is still what `storedHash` says. */
export async function saveGitFs(
  sources: S3Client,
  projectId: string,
  dir: string,
  storedHash?: string,
) {
  const files = await listFiles(join(dir, ".git"));
  const body = JSON.stringify(
    Object.fromEntries(
      [...files]
        .toSorted(([a], [b]) => (a < b ? -1 : 1))
        .map(([path, bytes]) => [
          `${bundleRoot}.git/${path}`,
          Buffer.from(bytes).toString("base64"),
        ]),
    ),
  );
  if ((await sha256Hex(body)) === storedHash) return;
  await sources.send(
    new PutObjectCommand({
      Bucket: env.SOURCES_BUCKET,
      Key: gitBundleObjectKey(projectId),
      Body: body,
      ContentType: "application/json",
    }),
  );
}
