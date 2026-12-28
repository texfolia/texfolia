import * as v from "valibot";

export const diagnosticSchema = v.array(
  v.object({
    file: v.optional(v.string()),
    line: v.optional(v.number()),
    severity: v.picklist(["error", "warning", "info"]),
    message: v.string(),
  }),
);
export type CompileDiagnostic = v.InferOutput<typeof diagnosticSchema>[number];

const timingSchema = v.object({
  /** Null when the compiler refused a project before it ran an engine. */
  compileMs: v.nullish(v.pipe(v.number(), v.minValue(0))),
  engineStartedAt: v.optional(v.number()),
});
const placementSchema = v.object({
  waitMs: v.optional(v.pipe(v.number(), v.minValue(0))),
});
const errorSchema = v.object({ error: v.string() });
const resultSchema = v.object({
  log: v.string(),
  diagnostics: diagnosticSchema,
  pdf: v.optional(v.string()),
  files: v.array(v.object({ path: v.string(), key: v.string() })),
  error: v.optional(v.string()),
  timing: v.optional(timingSchema),
  needsConvergence: v.optional(v.boolean()),
});

export interface ParsedCompilerResponse {
  succeeded: boolean;
  billable: boolean;
  outcome:
    | "succeeded"
    | "latex_error"
    | "timeout"
    | "output_too_large"
    | "cancelled"
    | "queue_unavailable"
    | "infra_error";
  compileMs: number;
  queueWaitMs: number;
  engineStartedAt?: number;
  needsConvergence?: boolean;
  pdfPath?: string;
  pdfSize?: number;
  log: string;
  diagnostics: CompileDiagnostic[];
  error?: string;
  files?: { path: string; key: string }[];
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
    const size = Number.parseInt(sizeStr, 8);
    if (
      !Number.isSafeInteger(size) ||
      size < 0 ||
      offset + 512 + size > buffer.length
    )
      break;
    const typeFlag = header[156];

    offset += 512;
    const data = buffer.subarray(offset, offset + size);
    offset += Math.ceil(size / 512) * 512;

    if (name && (typeFlag === 0 || typeFlag === 48)) {
      entries.set(name.replace(/^\.\//, ""), data);
    }
  }

  return entries;
}

function parseJson(text: string | null): unknown {
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }
}

export function classifyCompileOutcome(
  status: number,
  compileMs: number,
): { outcome: ParsedCompilerResponse["outcome"]; billable: boolean } {
  if (status === 200) return { outcome: "succeeded", billable: compileMs > 0 };
  if (status === 422)
    return { outcome: "latex_error", billable: compileMs > 0 };
  if (status === 408) return { outcome: "timeout", billable: compileMs > 0 };
  if (status === 413) {
    return { outcome: "output_too_large", billable: compileMs > 0 };
  }
  if (status === 409) return { outcome: "cancelled", billable: compileMs > 0 };
  if (status === 503) return { outcome: "queue_unavailable", billable: false };
  return { outcome: "infra_error", billable: false };
}

export async function parseCompilerResponse(
  res: Response,
): Promise<ParsedCompilerResponse> {
  const timing = v.safeParse(
    timingSchema,
    parseJson(res.headers.get("x-compile-timing")),
  );
  const placement = v.safeParse(
    placementSchema,
    parseJson(res.headers.get("x-compile-placement")),
  );
  const queueWaitMs = placement.success
    ? Math.round(placement.output.waitMs ?? 0)
    : 0;
  const headerTiming = timing.success ? timing.output : undefined;

  if (res.headers.get("content-type")?.includes("application/x-tar")) {
    const entries = readTarEntries(new Uint8Array(await res.arrayBuffer()));
    const raw = entries.get("result.json");
    const result = v.safeParse(
      resultSchema,
      raw ? parseJson(new TextDecoder().decode(raw)) : undefined,
    );
    if (!result.success)
      throw new Error("Compiler returned an invalid result archive");

    const { pdf, files, diagnostics, log, needsConvergence } = result.output;
    const pdfSize = entries.get("output.pdf")?.byteLength;
    const succeeded =
      res.ok &&
      Boolean(pdfSize && pdf && files.some(({ path }) => path === pdf));
    if (res.ok && !succeeded)
      throw new Error("Compiler did not save the requested PDF");
    const compileMs = Math.round(
      result.output.timing?.compileMs ?? headerTiming?.compileMs ?? 0,
    );
    return {
      ...classifyCompileOutcome(res.status, compileMs),
      succeeded,
      compileMs,
      queueWaitMs,
      engineStartedAt:
        result.output.timing?.engineStartedAt ?? headerTiming?.engineStartedAt,
      needsConvergence,
      pdfPath: pdf,
      pdfSize,
      files,
      diagnostics,
      log,
      error: succeeded
        ? undefined
        : (result.output.error ??
          diagnostics.find(({ severity }) => severity === "error")?.message ??
          `Compilation failed (HTTP ${res.status})`),
    };
  }

  const text = (await res.text()).trim();
  const result = v.safeParse(errorSchema, parseJson(text));
  const message =
    (result.success ? result.output.error : text) ||
    `Compiler returned HTTP ${res.status}`;
  const compileMs = Math.round(headerTiming?.compileMs ?? 0);
  return {
    ...classifyCompileOutcome(res.ok ? 500 : res.status, compileMs),
    succeeded: false,
    compileMs,
    queueWaitMs,
    log: message,
    diagnostics: [{ severity: "error", message }],
    error: message,
  };
}
