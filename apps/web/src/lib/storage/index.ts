import * as v from "valibot";

import { mebibyte, publicPlanLimits } from "#/features/billing/plans";
import { sourcePathSchema } from "#/features/projects/path-policy";

export const maxSourceFileBytes = Math.max(
  ...Object.values(publicPlanLimits).map((limits) => limits.sourceFileBytes),
);
export const maxSourceProjectBytes = Math.max(
  ...Object.values(publicPlanLimits).map((limits) => limits.sourceProjectBytes),
);
export const sourceContentSchema = v.pipe(
  v.string(),
  v.maxLength(
    4 * Math.ceil(maxSourceFileBytes / 3),
    `File exceeds ${maxSourceFileBytes / mebibyte} MiB. Choose a smaller file.`,
  ),
  v.regex(/^[A-Za-z0-9+/]*={0,2}$/),
  v.check((value) => value.length % 4 === 0, "Invalid base64 content"),
);

export type SourceFiles = Record<string, string | { base64: string }>;

export function extensionOf(name: string) {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

const imageTypes = new Map([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["svg", "image/svg+xml"],
  ["webp", "image/webp"],
  ["avif", "image/avif"],
  ["bmp", "image/bmp"],
  ["ico", "image/x-icon"],
]);

export function imageType(name: string): string | undefined {
  return imageTypes.get(extensionOf(name));
}

export function previewType(name: string) {
  return (
    imageType(name) ??
    (extensionOf(name) === "pdf" ? "application/pdf" : undefined)
  );
}

export function hasSourcePreview(name: string) {
  return /\.(?:md|markdown|svg)$/i.test(name);
}

export function sourceFileKind(file: {
  name: string;
  type: string;
}): "text" | "binary" {
  return /\.(tex|ltx|latex|bib|sty|cls|clo|bst|bbx|cbx|lbx|cfg|def|json|yaml|yml|toml|ini|csv|tsv|md|markdown|txt|svg|xml|lua|py|r|jl|sh|js|ts|css|html)$/i.test(
    file.name,
  ) || file.type.startsWith("text/")
    ? "text"
    : "binary";
}

// Node's base64 is native on the server. Browsers have no Buffer.
const native = typeof Buffer === "undefined" ? null : Buffer;

export function encodeSource(bytes: Uint8Array) {
  if (native)
    return native
      .from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      .toString("base64");
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}

export function decodeSource(base64: string): Uint8Array<ArrayBuffer> {
  if (native) {
    // Small buffers share a pool, so return a plain view of these bytes only.
    const { buffer, byteOffset, byteLength } = native.from(base64, "base64");
    return new Uint8Array(buffer, byteOffset, byteLength);
  }
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

export async function hashSource(bytes: Uint8Array): Promise<string> {
  const input =
    bytes.buffer instanceof ArrayBuffer
      ? (bytes as Uint8Array<ArrayBuffer>)
      : new Uint8Array(bytes);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export const saveSourceSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
  nodeId: v.pipe(v.string(), v.uuid()),
  expectedObjectKey: v.nullable(v.string()),
  content: sourceContentSchema,
});

export function sourceHashFromKey(
  objectKey: string | null | undefined,
): string | null {
  if (!objectKey) return null;
  const name = objectKey.slice(objectKey.lastIndexOf("/") + 1);
  const match = /(?:^|-)([0-9a-f]{64})$/.exec(name);
  return match?.[1] ?? null;
}

export function sourcePathError(path: string) {
  const parsed = v.safeParse(sourcePathSchema, path);
  return parsed.success
    ? null
    : (parsed.issues[0]?.message ?? "Invalid source path.");
}

export class InvalidSourcePathError extends Error {}

export function assertSourcePath(path: string) {
  const error = sourcePathError(path);
  if (error)
    throw new InvalidSourcePathError(`${JSON.stringify(path)}: ${error}`);
}
