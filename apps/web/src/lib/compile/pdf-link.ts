import type { Db } from "@texfolia/db";
import { project, projectJob } from "@texfolia/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import * as v from "valibot";

import { readBuildFile } from "#/lib/builds/storage";

/**
 * Short-lived signed links to one build's PDF, for MCP clients. The link is a
 * bearer credential: whoever holds the URL can download that PDF until it
 * expires, with no session. It names one project and job, and it stops working
 * early if the project is deleted or the build's PDF is gone.
 */
export const pdfLinkSeconds = 15 * 60;

const purpose = "texfolia-pdf-link-v1";
const encoder = new TextEncoder();
const idSchema = v.pipe(v.string(), v.uuid());
const signatureSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/));

export function pdfLinkPath(projectId: string, jobId: string) {
  return `/api/pdf/${projectId}/${jobId}`;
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

function message(projectId: string, jobId: string, expires: number) {
  return encoder.encode(`${purpose}\n${projectId}\n${jobId}\n${expires}`);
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

export async function signPdfLink({
  secret,
  baseURL,
  projectId,
  jobId,
  now = Date.now(),
}: {
  secret: string;
  baseURL: string;
  projectId: string;
  jobId: string;
  now?: number;
}) {
  const expires = Math.floor(now / 1000) + pdfLinkSeconds;
  const signature = await crypto.subtle.sign(
    "HMAC",
    await key(secret),
    message(projectId, jobId, expires),
  );
  const url = new URL(pdfLinkPath(projectId, jobId), baseURL);
  url.searchParams.set("expires", String(expires));
  url.searchParams.set("signature", toBase64Url(signature));
  return { url: url.href, expiresAt: new Date(expires * 1000).toISOString() };
}

/** Whether a link is genuine and unexpired. Never throws on bad input. */
export async function verifyPdfLink({
  secret,
  projectId,
  jobId,
  expires,
  signature,
  now = Date.now(),
}: {
  secret: string;
  projectId: string;
  jobId: string;
  expires: string | null;
  signature: string | null;
  now?: number;
}) {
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
    message(projectId, jobId, expiresAt),
  );
}

const refused = () =>
  Response.json(
    { error: "This PDF link is invalid or has expired." },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );

/** Serves the PDF a signed link names, or a 404 that says nothing more. */
export async function servePdfLink({
  request,
  db,
  secret,
  projectId,
  jobId,
}: {
  request: Request;
  db: Db;
  secret: string;
  projectId: string;
  jobId: string;
}) {
  const url = new URL(request.url);
  const expires = url.searchParams.get("expires");
  if (
    !(await verifyPdfLink({
      secret,
      projectId,
      jobId,
      expires,
      signature: url.searchParams.get("signature"),
    }))
  )
    return refused();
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
  // A finished build's PDF never changes, so storage serves it directly.
  const body =
    job?.objectKey && (await readBuildFile(projectId, job.objectKey));
  if (!body) return refused();
  const maxAge = Math.max(0, Number(expires) - Math.floor(Date.now() / 1000));
  return new Response(body, {
    headers: {
      "Cache-Control": `private, max-age=${maxAge}`,
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="output.pdf"`,
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
    },
  });
}
