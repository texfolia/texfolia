import { type CompileEngineName, compileEngines } from "@texfolia/latex";

import { getOrganizationPlanTier } from "#lib/server/billing.ts";
import { executeBilledCompile } from "#lib/server/compile.ts";
import { resolveUserOrganization } from "#lib/server/organizations.ts";

import type { RequestHandler } from "./$types";

const privateHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const maxInlineRequestBytes = 16 * 1024 * 1024;
const maxInlineSourceBytes = 10 * 1024 * 1024;
const maxProjectFiles = 1000;
const rateBuckets = new Map<string, number[]>();

function checkLocalRateLimit(key: string, limit: number, windowMs = 10_000) {
  const now = Date.now();
  const recent = (rateBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    const oldest = recent[0] ?? now;
    const retryAfter = Math.max(
      1,
      Math.ceil((windowMs - (now - oldest)) / 1000),
    );
    rateBuckets.set(key, recent);
    return { ok: false as const, retryAfter };
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  return { ok: true as const };
}

const validEngines = new Set<string>(compileEngines);
const base64Re = /^[A-Za-z0-9+/]*={0,2}$/;

function failure(
  status: number,
  error: string,
  headers?: Record<string, string>,
) {
  return Response.json(
    { error },
    { status, headers: { ...privateHeaders, ...headers } },
  );
}

function isRelativeSafePath(p: string): boolean {
  if (!p || p.startsWith("/") || p.includes("\\") || p.includes("\0"))
    return false;
  return !p.split("/").some((seg) => !seg || seg === "." || seg === "..");
}

export const POST: RequestHandler = async ({ request, locals, platform }) => {
  const authHeader = request.headers.get("authorization");
  const key = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;
  if (!key) {
    return failure(401, "A valid Texfolia compile API key is required.", {
      "WWW-Authenticate": 'Bearer realm="Texfolia Compile"',
    });
  }

  const verified = await (
    locals.auth.api as unknown as {
      verifyApiKey(input: { body: { key: string } }): Promise<{
        valid: boolean;
        key?: {
          userId?: string;
          referenceId?: string;
          enabled?: boolean;
          metadata?: Record<string, unknown> | null;
        };
      }>;
    }
  ).verifyApiKey({ body: { key } });
  const userId = verified.key?.userId ?? verified.key?.referenceId ?? null;
  if (!verified.valid || verified.key?.enabled === false || !userId) {
    return failure(401, "A valid Texfolia compile API key is required.", {
      "WWW-Authenticate": 'Bearer realm="Texfolia Compile"',
    });
  }

  const keyOrgId =
    typeof verified.key?.metadata?.organizationId === "string"
      ? verified.key.metadata.organizationId
      : null;
  const org = await resolveUserOrganization(locals.db, userId, keyOrgId);
  if (!org) {
    return failure(403, "No active organization found for this API key.");
  }

  const ct = request.headers
    .get("content-type")
    ?.split(";")[0]
    ?.trim()
    .toLowerCase();
  if (ct !== "application/json") {
    return failure(415, "Send the compile request as application/json.");
  }

  if (Number(request.headers.get("content-length")) > maxInlineRequestBytes) {
    return failure(413, "Compile request exceeds 16 MiB.");
  }

  const body = (await request.json().catch(() => null)) as {
    mainFile?: unknown;
    engine?: unknown;
    files?: unknown;
  } | null;

  if (
    !body ||
    typeof body.mainFile !== "string" ||
    !body.mainFile.endsWith(".tex") ||
    !isRelativeSafePath(body.mainFile) ||
    !Array.isArray(body.files) ||
    body.files.length === 0 ||
    body.files.length > maxProjectFiles
  ) {
    return failure(
      400,
      "Send a .tex mainFile and up to 1,000 files with relative paths and base64 content.",
    );
  }

  const engine = (body.engine ?? "pdflatex") as CompileEngineName;
  if (!validEngines.has(engine)) {
    return failure(400, "Engine must be pdflatex, xelatex, or lualatex.");
  }

  const files: { path: string; content: string }[] = [];
  const paths = new Set<string>();
  let totalBytes = 0;

  for (const item of body.files) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof (item as { path?: unknown }).path !== "string" ||
      typeof (item as { content?: unknown }).content !== "string"
    ) {
      return failure(
        400,
        "Send a .tex mainFile and up to 1,000 files with relative paths and base64 content.",
      );
    }
    const p = (item as { path: string }).path;
    const content = (item as { content: string }).content;
    if (!isRelativeSafePath(p)) {
      return failure(400, "File paths must be relative.");
    }
    if (paths.has(p)) {
      return failure(400, "File paths must be unique.");
    }
    if (content.length % 4 !== 0 || !base64Re.test(content)) {
      return failure(
        400,
        "Send a .tex mainFile and up to 1,000 files with relative paths and base64 content.",
      );
    }
    paths.add(p);
    totalBytes += Math.floor((content.length * 3) / 4);
    files.push({ path: p, content });
  }

  for (const p of paths) {
    for (
      let slash = p.indexOf("/");
      slash !== -1;
      slash = p.indexOf("/", slash + 1)
    ) {
      if (paths.has(p.slice(0, slash))) {
        return failure(400, "A file path cannot also name a directory.");
      }
    }
  }

  if (!paths.has(body.mainFile)) {
    return failure(400, "Include the main document in files.");
  }
  if (totalBytes >= maxInlineSourceBytes) {
    return failure(413, "Project files must total less than 10 MiB.");
  }

  // Admission & plan-aware rate limit scoped to the organization payer.
  const plan = await getOrganizationPlanTier(locals.db, org.id);
  const isPaid = plan !== "free";
  const cfLimit = platform?.env?.COMPILE_LIMIT;
  if (cfLimit && !isPaid) {
    const allowed = await cfLimit.limit({ key: org.id });
    if (!allowed.success) {
      return failure(
        429,
        "Compile rate limit exceeded. Wait a moment and try again.",
        { "Retry-After": "10" },
      );
    }
  } else {
    const rate = checkLocalRateLimit(org.id, isPaid ? 20 : 5);
    if (!rate.ok) {
      return failure(
        429,
        "Compile rate limit exceeded. Wait a moment and try again.",
        { "Retry-After": String(rate.retryAfter) },
      );
    }
  }

  const compileId = crypto.randomUUID();
  const exec = await executeBilledCompile({
    db: locals.db,
    organizationId: org.id,
    userId,
    compileId,
    timeoutMs: isPaid ? 300_000 : 60_000,
    priority: isPaid ? 5 : 3,
    payload: {
      projectId: compileId,
      engine,
      mainFile: body.mainFile,
      inlineSources: files,
    },
    signal: request.signal,
  });

  if (!exec.ok) {
    return failure(exec.status, exec.error);
  }

  const parsed = exec.response;
  if (parsed.succeeded && parsed.pdfBytes && parsed.pdfBytes.byteLength > 0) {
    return new Response(new Uint8Array(parsed.pdfBytes), {
      status: 200,
      headers: {
        ...privateHeaders,
        "Content-Type": "application/pdf",
        "X-Texfolia-Exit-Code": "0",
      },
    });
  }

  const status =
    parsed.status === 422 ||
    parsed.status === 408 ||
    parsed.status === 413 ||
    parsed.status === 409
      ? parsed.status
      : 503;

  return new Response(parsed.log || parsed.error || "Compilation failed", {
    status,
    headers: {
      ...privateHeaders,
      "Content-Type": "text/plain; charset=utf-8",
      "X-Texfolia-Exit-Code": String(parsed.exitCode ?? 1),
    },
  });
};
