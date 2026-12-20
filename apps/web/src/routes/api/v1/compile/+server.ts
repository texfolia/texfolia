import { and, eq } from "drizzle-orm";

import { recordUsageAndMaybeAutoRefill } from "#lib/server/billing.ts";
import { type CompileEngine, compilerConfig } from "#lib/server/compile.ts";
import { subscription } from "#lib/server/db/auth-schema.ts";

import type { RequestHandler } from "./$types";

const privateHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const maxInlineRequestBytes = 16 * 1024 * 1024;
const maxInlineSourceBytes = 10 * 1024 * 1024;
const maxProjectFiles = 1000;
const rateBuckets = new Map<string, number[]>();

function checkLocalRateLimit(userId: string, limit: number, windowMs = 10_000) {
  const now = Date.now();
  const recent = (rateBuckets.get(userId) ?? []).filter(
    (t) => now - t < windowMs,
  );
  if (recent.length >= limit) {
    const oldest = recent[0] ?? now;
    const retryAfter = Math.max(
      1,
      Math.ceil((windowMs - (now - oldest)) / 1000),
    );
    rateBuckets.set(userId, recent);
    return { ok: false as const, retryAfter };
  }
  recent.push(now);
  rateBuckets.set(userId, recent);
  return { ok: true as const };
}
const validEngines = new Set<CompileEngine>([
  "pdflatex",
  "xelatex",
  "lualatex",
]);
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

function readTarEntries(buffer: Uint8Array): Map<string, Uint8Array> {
  const entries = new Map<string, Uint8Array>();
  const decoder = new TextDecoder();
  let offset = 0;
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const rawName = decoder
      .decode(header.subarray(0, 100))
      .replace(/\0.*$/, "");
    const rawPrefix = decoder
      .decode(header.subarray(345, 500))
      .replace(/\0.*$/, "");
    const name = rawPrefix ? `${rawPrefix}/${rawName}` : rawName;
    const size =
      Number.parseInt(
        decoder.decode(header.subarray(124, 136)).replace(/\0.*$/, "").trim(),
        8,
      ) || 0;
    const typeFlag = header[156];
    offset += 512;
    const data = buffer.subarray(offset, offset + size);
    offset += Math.ceil(size / 512) * 512;
    if (name && (typeFlag === 0 || typeFlag === 48)) {
      entries.set(name.replace(/^\.\//, ""), data.slice());
    }
  }
  return entries;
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
        key?: { userId?: string; referenceId?: string; enabled?: boolean };
      }>;
    }
  ).verifyApiKey({ body: { key } });
  const userId = verified.key?.userId ?? verified.key?.referenceId ?? null;
  if (!verified.valid || verified.key?.enabled === false || !userId) {
    return failure(401, "A valid Texfolia compile API key is required.", {
      "WWW-Authenticate": 'Bearer realm="Texfolia Compile"',
    });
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

  const engine = (body.engine ?? "pdflatex") as CompileEngine;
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

  // Admission & plan-aware rate limit
  const [activeSub] = await locals.db
    .select({ plan: subscription.plan })
    .from(subscription)
    .where(
      and(
        eq(subscription.referenceId, userId),
        eq(subscription.status, "active"),
      ),
    )
    .limit(1);
  const isPaid = Boolean(activeSub && activeSub.plan !== "free");
  const cfLimit = (
    platform?.env as
      | {
          COMPILE_LIMIT?: {
            limit(o: { key: string }): Promise<{ success: boolean }>;
          };
        }
      | undefined
  )?.COMPILE_LIMIT;
  if (cfLimit && !isPaid) {
    const allowed = await cfLimit.limit({ key: userId });
    if (!allowed.success) {
      return failure(
        429,
        "Compile rate limit exceeded. Wait a moment and try again.",
        { "Retry-After": "10" },
      );
    }
  } else {
    const rate = checkLocalRateLimit(userId, isPaid ? 20 : 5);
    if (!rate.ok) {
      return failure(
        429,
        "Compile rate limit exceeded. Wait a moment and try again.",
        { "Retry-After": String(rate.retryAfter) },
      );
    }
  }

  const { url, token } = compilerConfig();
  const id = crypto.randomUUID();
  const startedAt = Date.now();
  const res = await fetch(`${url}/compile`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Compile-Id": id,
      "X-Compile-Timeout-Ms": isPaid ? "300000" : "60000",
      "X-Compile-Priority": isPaid ? "5" : "3",
    },
    body: JSON.stringify({
      projectId: id,
      engine,
      mainFile: body.mainFile,
      inlineSources: files,
    }),
    signal: AbortSignal.timeout(isPaid ? 305_000 : 65_000),
  });

  const elapsedMs = Math.max(100, Date.now() - startedAt);
  // Meter compile usage and settle against prepaid credits when applicable
  const costNanos = BigInt(Math.ceil((elapsedMs / 3_600_000) * 100_000_000));
  void recordUsageAndMaybeAutoRefill(locals.db, {
    accountId: userId,
    isOrg: false,
    meter: "compile",
    costNanos,
    units: BigInt(elapsedMs),
    userId,
  }).catch(() => {});

  if (!res.ok) {
    const rawLog = await res.text().catch(() => "");
    const exitCode = res.headers.get("X-Compile-Exit-Code") ?? "1";
    return new Response(rawLog || "Compilation failed", {
      status: res.status === 422 ? 422 : 503,
      headers: {
        ...privateHeaders,
        "Content-Type": "text/plain; charset=utf-8",
        "X-Texfolia-Exit-Code": exitCode,
      },
    });
  }

  const entries = readTarEntries(new Uint8Array(await res.arrayBuffer()));
  const pdf = entries.get("output.pdf") ?? entries.get("document.pdf");
  if (pdf && pdf.byteLength > 0) {
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        ...privateHeaders,
        "Content-Type": "application/pdf",
        "X-Texfolia-Exit-Code": "0",
      },
    });
  }

  const resultRaw = entries.get("result.json");
  const parsed = resultRaw
    ? (JSON.parse(new TextDecoder().decode(resultRaw)) as {
        log?: string;
        error?: string;
      })
    : {};
  return new Response(parsed.log || parsed.error || "Compilation failed", {
    status: 422,
    headers: {
      ...privateHeaders,
      "Content-Type": "text/plain; charset=utf-8",
      "X-Texfolia-Exit-Code": "1",
    },
  });
};
