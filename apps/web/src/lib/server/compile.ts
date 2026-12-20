import {
  COMPILER_TOKEN,
  COMPILER_URL,
  STRIPE_SECRET_KEY,
} from "$app/env/private";
import { and, desc, eq, isNull } from "drizzle-orm";

import { recordUsageAndMaybeAutoRefill } from "#lib/server/billing.ts";
import type { Db } from "#lib/server/db/index.ts";
import { project, projectJob, projectNode } from "#lib/server/db/schema.ts";
import { buildNodePaths, pickMainFile } from "#lib/server/projects.ts";
import type { ObjectBucket } from "#lib/server/storage.ts";

export type CompileEngine = "pdflatex" | "xelatex" | "lualatex";

export interface CompileDiagnostic {
  file?: string;
  line?: number;
  severity: "error" | "warning" | "info";
  message: string;
}

export interface CompileResult {
  jobId: string;
  status: "succeeded" | "failed";
  durationMs: number;
  log: string;
  diagnostics: CompileDiagnostic[];
  error?: string;
  pdfUrl?: string;
  synctexUrl?: string;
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
    const sizeStr = decoder
      .decode(header.subarray(124, 136))
      .replace(/\0.*$/, "")
      .trim();
    const size = Number.parseInt(sizeStr, 8) || 0;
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

export function compilerConfig() {
  const url = (COMPILER_URL || "http://localhost:8080")
    .split(",")[0]!
    .trim()
    .replace(/\/+$/, "");
  const token = COMPILER_TOKEN || "local_compiler_token";
  return { url, token };
}

export async function compileProject(opts: {
  db: Db;
  artifacts: ObjectBucket;
  projectId: string;
  engine?: CompileEngine;
  mainFile?: string;
  clean?: boolean;
  fast?: boolean;
}): Promise<CompileResult> {
  const startedAt = new Date();
  const nodes = await opts.db
    .select()
    .from(projectNode)
    .where(
      and(
        eq(projectNode.projectId, opts.projectId),
        isNull(projectNode.deletedAt),
      ),
    );

  const paths = buildNodePaths(nodes);
  const chosen = pickMainFile(paths, opts.mainFile);
  const mainFile = chosen?.path ?? opts.mainFile ?? "main.tex";
  const engine: CompileEngine = opts.engine ?? "pdflatex";

  const sources = paths
    .filter((n) => n.kind !== "folder")
    .map((n) => ({
      path: n.path,
      key: n.objectKey ?? "",
      size: n.sizeBytes,
    }));

  const [job] = await opts.db
    .insert(projectJob)
    .values({
      projectId: opts.projectId,
      status: "running",
      sizeBytes: 0n,
      startedAt,
    })
    .returning();

  const { url, token } = compilerConfig();
  const startedMs = performance.now();

  try {
    const res = await fetch(`${url}/compile`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-Compile-Id": job.id,
        "X-Compile-Timeout-Ms": "60000",
        "X-Compile-Priority": "5",
        "X-Compile-Affinity": opts.projectId,
      },
      body: JSON.stringify({
        projectId: opts.projectId,
        engine,
        mainFile,
        ...(opts.clean ? { clean: true } : {}),
        ...(opts.fast && !opts.clean ? { fast: true } : {}),
        sources,
      }),
      signal: AbortSignal.timeout(65_000),
    });

    const durationMs = Math.round(performance.now() - startedMs);

    if (!res.ok) {
      const rawErr = await res
        .text()
        .catch(() => `Compiler returned HTTP ${res.status}`);
      const errText =
        rawErr.replaceAll("\0", "").trim() ||
        `Compiler returned HTTP ${res.status}`;
      await opts.db
        .update(projectJob)
        .set({
          status: "failed",
          error: errText.slice(0, 2000),
          finishedAt: new Date(),
          durationMs,
        })
        .where(eq(projectJob.id, job.id));
      return {
        jobId: job.id,
        status: "failed",
        durationMs,
        log: errText,
        diagnostics: [{ severity: "error", message: errText }],
        error: errText,
      };
    }

    const tarBytes = new Uint8Array(await res.arrayBuffer());
    const entries = readTarEntries(tarBytes);

    const resultRaw = entries.get("result.json");
    const parsedResult = resultRaw
      ? (JSON.parse(new TextDecoder().decode(resultRaw)) as {
          ok?: boolean;
          log?: string;
          diagnostics?: CompileDiagnostic[];
          error?: string;
          files?: { path?: string; key?: string }[];
        })
      : {};

    const pdfBytes = entries.get("output.pdf") ?? entries.get("document.pdf");
    let synctexBytes =
      entries.get("output.synctex.gz") ??
      entries.get("output.synctex") ??
      entries.get("document.synctex.gz");
    if (!synctexBytes && Array.isArray(parsedResult.files)) {
      const synctexEntry = parsedResult.files.find(
        (f) =>
          f.key &&
          (f.path?.endsWith(".synctex.gz") || f.path?.endsWith(".synctex")),
      );
      if (synctexEntry?.key) {
        const obj = await opts.artifacts.get(synctexEntry.key);
        if (obj) synctexBytes = new Uint8Array(await obj.arrayBuffer());
      }
    }

    const succeeded = Boolean(pdfBytes && pdfBytes.byteLength > 0);
    let objectKey: string | null = null;
    let sizeBytes = 0n;

    if (succeeded && pdfBytes) {
      objectKey = `projects/${opts.projectId}/builds/${job.id}/main.pdf`;
      sizeBytes = BigInt(pdfBytes.byteLength);
      await opts.artifacts.put(objectKey, pdfBytes, {
        contentType: "application/pdf",
      });
    }

    if (synctexBytes && synctexBytes.byteLength > 0) {
      await opts.artifacts.put(
        `builds/${opts.projectId}/${job.id}/output.synctex`,
        synctexBytes,
        {
          contentType: "application/octet-stream",
        },
      );
    }

    const diagnostics = Array.isArray(parsedResult.diagnostics)
      ? parsedResult.diagnostics
      : [];
    const log = parsedResult.log ?? "";
    const error = succeeded
      ? undefined
      : parsedResult.error || "Compilation failed";

    await opts.db
      .update(projectJob)
      .set({
        status: succeeded ? "succeeded" : "failed",
        objectKey,
        sizeBytes,
        log: log.slice(0, 512 * 1024),
        diagnostics,
        error: error ?? null,
        finishedAt: new Date(),
        durationMs,
      })
      .where(eq(projectJob.id, job.id));

    if (succeeded) {
      const [projRow] = await opts.db
        .select({
          ownerId: project.ownerId,
          organizationId: project.organizationId,
        })
        .from(project)
        .where(eq(project.id, opts.projectId))
        .limit(1);
      const accountId = projRow?.organizationId ?? projRow?.ownerId;
      if (accountId) {
        await recordUsageAndMaybeAutoRefill(opts.db, {
          accountId,
          isOrg: Boolean(projRow?.organizationId),
          meter: "compile",
          costNanos: 0n,
          units: 1n,
          projectId: opts.projectId,
          stripeKey: STRIPE_SECRET_KEY || undefined,
        }).catch(() => {});
      }
    }

    return {
      jobId: job.id,
      status: succeeded ? "succeeded" : "failed",
      durationMs,
      log,
      diagnostics,
      error,
      pdfUrl: succeeded ? `/api/pdf/${opts.projectId}/${job.id}` : undefined,
      synctexUrl: synctexBytes
        ? `/api/synctex/${opts.projectId}/${job.id}`
        : undefined,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - startedMs);
    const message =
      err instanceof Error ? err.message : "Compile request failed";
    await opts.db
      .update(projectJob)
      .set({
        status: "failed",
        error: message,
        finishedAt: new Date(),
        durationMs,
      })
      .where(eq(projectJob.id, job.id));
    return {
      jobId: job.id,
      status: "failed",
      durationMs,
      log: message,
      diagnostics: [{ severity: "error", message }],
      error: message,
    };
  }
}

export async function compileInlineSources(opts: {
  engine?: CompileEngine;
  mainFile: string;
  files: { path: string; content: string }[];
}): Promise<{
  ok: boolean;
  pdf?: Uint8Array;
  log: string;
  diagnostics: CompileDiagnostic[];
  error?: string;
}> {
  const { url, token } = compilerConfig();
  const id = crypto.randomUUID();
  const res = await fetch(`${url}/compile`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Compile-Id": id,
      "X-Compile-Timeout-Ms": "60000",
      "X-Compile-Priority": "3",
    },
    body: JSON.stringify({
      projectId: id,
      engine: opts.engine ?? "pdflatex",
      mainFile: opts.mainFile,
      inlineSources: opts.files.map((f) => {
        const bytes = new TextEncoder().encode(f.content);
        let bin = "";
        for (let i = 0; i < bytes.length; i++)
          bin += String.fromCharCode(bytes[i]!);
        return { path: f.path, content: btoa(bin) };
      }),
    }),
    signal: AbortSignal.timeout(65_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => `HTTP ${res.status}`);
    return {
      ok: false,
      log: text,
      diagnostics: [{ severity: "error", message: text }],
      error: text,
    };
  }

  const entries = readTarEntries(new Uint8Array(await res.arrayBuffer()));
  const resultRaw = entries.get("result.json");
  const parsed = resultRaw
    ? (JSON.parse(new TextDecoder().decode(resultRaw)) as {
        log?: string;
        diagnostics?: CompileDiagnostic[];
        error?: string;
      })
    : {};
  const pdf = entries.get("output.pdf") ?? entries.get("document.pdf");
  return {
    ok: Boolean(pdf && pdf.byteLength > 0),
    pdf,
    log: parsed.log ?? "",
    diagnostics: Array.isArray(parsed.diagnostics) ? parsed.diagnostics : [],
    error: pdf ? undefined : parsed.error || "Compilation failed",
  };
}

export async function listCompileJobs(db: Db, projectId: string, limit = 15) {
  const rows = await db
    .select()
    .from(projectJob)
    .where(eq(projectJob.projectId, projectId))
    .orderBy(desc(projectJob.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    durationMs: row.durationMs,
    sizeBytes: Number(row.sizeBytes),
    log: row.log ?? "",
    diagnostics: (Array.isArray(row.diagnostics)
      ? row.diagnostics
      : []) as CompileDiagnostic[],
    error: row.error,
    pdfUrl: row.objectKey ? `/api/pdf/${projectId}/${row.id}` : undefined,
    synctexUrl: row.objectKey
      ? `/api/synctex/${projectId}/${row.id}`
      : undefined,
    createdAt: row.createdAt.toISOString(),
  }));
}
