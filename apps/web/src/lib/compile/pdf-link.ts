import type { Db } from "@texfolia/db";
import { project, projectJob } from "@texfolia/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import * as v from "valibot";

import { readBuildFile } from "#/lib/builds/storage";

/**
 * Short-lived signed links to one build's PDF or SyncTeX file, for MCP
 * clients. The link is a bearer credential: whoever holds the URL can download
 * that artifact until it expires, with no session. It names one project, job
 * and artifact kind, and it stops working early if the project is deleted or
 * the build's file is gone.
 */
export const pdfLinkSeconds = 15 * 60;

const artifacts = {
  pdf: {
    purpose: "texfolia-pdf-link-v1",
    path: (projectId: string, jobId: string) =>
      `/api/pdf/${projectId}/${jobId}`,
    key: (objectKey: string) => objectKey,
    contentType: "application/pdf",
    disposition: `inline; filename="output.pdf"`,
    refused: "This PDF link is invalid or has expired.",
  },
  synctex: {
    purpose: "texfolia-synctex-link-v1",
    path: (projectId: string, jobId: string) =>
      `/api/synctex/${projectId}/${jobId}`,
    key: (objectKey: string) =>
      /\.pdf$/i.test(objectKey)
        ? objectKey.replace(/\.pdf$/i, ".synctex.gz")
        : null,
    contentType: "application/gzip",
    disposition: `attachment; filename="output.synctex.gz"`,
    refused: "This SyncTeX link is invalid or has expired.",
  },
} as const;

type ArtifactKind = keyof typeof artifacts;

const encoder = new TextEncoder();
const idSchema = v.pipe(v.string(), v.uuid());
const signatureSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/));

export function pdfLinkPath(projectId: string, jobId: string) {
  return artifacts.pdf.path(projectId, jobId);
}

export function synctexLinkPath(projectId: string, jobId: string) {
  return artifacts.synctex.path(projectId, jobId);
}

function key(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function message(
  kind: ArtifactKind,
  projectId: string,
  jobId: string,
  expires: number,
) {
  return encoder.encode(
    `${artifacts[kind].purpose}\n${projectId}\n${jobId}\n${expires}`,
  );
}

function toBase64Url(bytes: ArrayBuffer) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/[=]+$/, "");
}

function fromBase64Url(value: string) {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

type SignLinkInput = {
  secret: string;
  baseURL: string;
  projectId: string;
  jobId: string;
  now?: number;
};

async function signArtifactLink(
  kind: ArtifactKind,
  { secret, baseURL, projectId, jobId, now = Date.now() }: SignLinkInput,
) {
  const expires = Math.floor(now / 1000) + pdfLinkSeconds;
  const signature = await crypto.subtle.sign(
    "HMAC",
    await key(secret),
    message(kind, projectId, jobId, expires),
  );
  const url = new URL(artifacts[kind].path(projectId, jobId), baseURL);
  url.searchParams.set("expires", String(expires));
  url.searchParams.set("signature", toBase64Url(signature));
  return { url: url.href, expiresAt: new Date(expires * 1000).toISOString() };
}

export function signPdfLink(input: SignLinkInput) {
  return signArtifactLink("pdf", input);
}

export function signSynctexLink(input: SignLinkInput) {
  return signArtifactLink("synctex", input);
}

type VerifyLinkInput = {
  secret: string;
  projectId: string;
  jobId: string;
  expires: string | null;
  signature: string | null;
  now?: number;
};

async function verifyArtifactLink(
  kind: ArtifactKind,
  {
    secret,
    projectId,
    jobId,
    expires,
    signature,
    now = Date.now(),
  }: VerifyLinkInput,
) {
  if (
    !v.is(idSchema, projectId) ||
    !v.is(idSchema, jobId) ||
    !v.is(signatureSchema, signature) ||
    !expires ||
    !/^\d{1,12}$/.test(expires)
  )
    return false;
  const expiresAt = Number(expires);
  const seconds = Math.floor(now / 1000);
  // A link never lasts longer than one issued now would.
  if (expiresAt <= seconds || expiresAt > seconds + pdfLinkSeconds)
    return false;
  return crypto.subtle.verify(
    "HMAC",
    await key(secret),
    fromBase64Url(signature),
    message(kind, projectId, jobId, expiresAt),
  );
}

/** Whether a PDF link is genuine and unexpired. Never throws on bad input. */
export function verifyPdfLink(input: VerifyLinkInput) {
  return verifyArtifactLink("pdf", input);
}

/** Whether a SyncTeX link is genuine and unexpired. Never throws on bad input. */
export function verifySynctexLink(input: VerifyLinkInput) {
  return verifyArtifactLink("synctex", input);
}

const refused = (kind: ArtifactKind) =>
  Response.json(
    { error: artifacts[kind].refused },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );

type ServeLinkInput = {
  request: Request;
  db: Db;
  secret: string;
  projectId: string;
  jobId: string;
  bucket?: Pick<R2Bucket, "get">;
};

async function serveArtifactLink(
  kind: ArtifactKind,
  { request, db, secret, projectId, jobId, bucket }: ServeLinkInput,
) {
  const url = new URL(request.url);
  const expires = url.searchParams.get("expires");
  if (
    !(await verifyArtifactLink(kind, {
      secret,
      projectId,
      jobId,
      expires,
      signature: url.searchParams.get("signature"),
    }))
  )
    return refused(kind);
  const [job] = await db
    .select({ objectKey: projectJob.objectKey })
    .from(projectJob)
    .innerJoin(project, eq(project.id, projectJob.projectId))
    .where(
      and(
        eq(projectJob.id, jobId),
        eq(projectJob.projectId, projectId),
        eq(projectJob.status, "succeeded"),
        isNull(project.deletedAt),
      ),
    );
  const artifact = artifacts[kind];
  const objectKey = job?.objectKey ? artifact.key(job.objectKey) : null;
  // A finished build's outputs never change, so storage serves them directly.
  const body =
    objectKey && (await readBuildFile(projectId, objectKey, { bucket }));
  if (!body) return refused(kind);
  const maxAge = Math.max(0, Number(expires) - Math.floor(Date.now() / 1000));
  return new Response(body, {
    headers: {
      "Cache-Control": `private, max-age=${maxAge}`,
      "Content-Type": artifact.contentType,
      "Content-Disposition": artifact.disposition,
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}

/** Serves the PDF a signed link names, or a 404 that says nothing more. */
export function servePdfLink(input: ServeLinkInput) {
  return serveArtifactLink("pdf", input);
}

/** Serves the .synctex.gz a signed link names, or a 404 that says nothing more. */
export function serveSynctexLink(input: ServeLinkInput) {
  return serveArtifactLink("synctex", input);
}
