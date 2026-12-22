export interface CompileDiagnostic {
  file?: string;
  line?: number;
  severity: "error" | "warning" | "info";
  message: string;
}

export interface CompileTiming {
  engineStartedAt?: number;
  compileMs?: number;
  inputPrepMs?: number;
  outputMs?: number;
  logParseMs?: number;
  preambleBuildMs?: number;
  bootMs?: number;
  needsConvergence?: boolean;
}

export interface ParsedCompilerResponse {
  status: number;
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
  exitCode?: number;
  needsConvergence?: boolean;
  pdfBytes?: Uint8Array;
  synctexBytes?: Uint8Array;
  log: string;
  diagnostics: CompileDiagnostic[];
  error?: string;
  files?: { path?: string; key?: string }[];
}

export function readTarEntries(buffer: Uint8Array): Map<string, Uint8Array> {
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

function parseJsonHeader<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Classifies whether a compiler response represents billable compiler execution
 * time. Bills user-caused LaTeX failures (422), compile timeouts (408),
 * output-too-large (413), and cancellations (409) after execution started
 * (`compileMs > 0`). Excludes queue wait and Texfolia infrastructure failures.
 */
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

/**
 * Parses both tar responses (`200`, `408`, `413`, `422`) and JSON/text error
 * responses (`409`, `500`, `503`) from `apps/compiler`, extracting actual
 * `compileMs` and excluding queue wait (`X-Compile-Placement.waitMs`).
 */
export async function parseCompilerResponse(
  res: Response,
  fallbackElapsedMs: number,
): Promise<ParsedCompilerResponse> {
  const contentType = res.headers.get("content-type") ?? "";
  const headerTiming = parseJsonHeader<CompileTiming>(
    res.headers.get("x-compile-timing"),
  );
  const placement = parseJsonHeader<{ waitMs?: number }>(
    res.headers.get("x-compile-placement"),
  );
  const queueWaitMs = Math.max(0, Math.round(placement?.waitMs ?? 0));

  const isTar =
    contentType.includes("application/x-tar") ||
    res.status === 200 ||
    res.status === 422 ||
    res.status === 408 ||
    res.status === 413;

  if (isTar && !contentType.includes("application/json")) {
    const rawBytes = new Uint8Array(await res.arrayBuffer());
    const entries = readTarEntries(rawBytes);
    const resultRaw = entries.get("result.json");
    if (resultRaw) {
      const parsed = JSON.parse(new TextDecoder().decode(resultRaw)) as {
        ok?: boolean;
        log?: string;
        diagnostics?: CompileDiagnostic[];
        error?: string;
        exitCode?: number;
        timing?: CompileTiming;
        needsConvergence?: boolean;
        files?: { path?: string; key?: string }[];
      };

      const pdfBytes = entries.get("output.pdf") ?? entries.get("document.pdf");
      const synctexBytes =
        entries.get("output.synctex.gz") ??
        entries.get("output.synctex") ??
        entries.get("document.synctex.gz");

      const reportedCompileMs =
        parsed.timing?.compileMs ?? headerTiming?.compileMs;
      const compileMs = Math.max(
        0,
        Math.round(
          reportedCompileMs !== undefined
            ? reportedCompileMs
            : Math.max(0, fallbackElapsedMs - queueWaitMs),
        ),
      );
      const { outcome, billable } = classifyCompileOutcome(
        res.status,
        compileMs,
      );
      const succeeded = Boolean(res.ok && pdfBytes && pdfBytes.byteLength > 0);
      const diagnostics = Array.isArray(parsed.diagnostics)
        ? parsed.diagnostics
        : [];
      const log = parsed.log ?? "";
      const error = succeeded
        ? undefined
        : parsed.error ||
          diagnostics.find((d) => d.severity === "error")?.message ||
          `Compilation failed (HTTP ${res.status})`;

      return {
        status: res.status,
        succeeded,
        billable,
        outcome,
        compileMs,
        queueWaitMs,
        engineStartedAt:
          parsed.timing?.engineStartedAt ?? headerTiming?.engineStartedAt,
        exitCode: parsed.exitCode,
        needsConvergence:
          parsed.needsConvergence ??
          parsed.timing?.needsConvergence ??
          headerTiming?.needsConvergence,
        pdfBytes,
        synctexBytes,
        log,
        diagnostics,
        error,
        files: parsed.files,
      };
    }

    const fallbackText = new TextDecoder()
      .decode(rawBytes)
      .replaceAll("\0", "")
      .trim();
    const compileMs = Math.max(0, Math.round(headerTiming?.compileMs ?? 0));
    const { outcome, billable } = classifyCompileOutcome(res.status, compileMs);
    const message = fallbackText || `Compiler returned HTTP ${res.status}`;
    return {
      status: res.status,
      succeeded: false,
      billable,
      outcome,
      compileMs,
      queueWaitMs,
      log: message,
      diagnostics: [{ severity: "error", message }],
      error: message,
    };
  }

  const text = await res
    .text()
    .catch(() => `Compiler returned HTTP ${res.status}`);
  let message =
    text.replaceAll("\0", "").trim() || `Compiler returned HTTP ${res.status}`;
  try {
    const parsed = JSON.parse(text) as { error?: string; message?: string };
    message = parsed.error ?? parsed.message ?? message;
  } catch {
    // plain text
  }

  const compileMs = Math.max(0, Math.round(headerTiming?.compileMs ?? 0));
  const { outcome, billable } = classifyCompileOutcome(res.status, compileMs);
  return {
    status: res.status,
    succeeded: false,
    billable,
    outcome,
    compileMs,
    queueWaitMs,
    log: message,
    diagnostics: [{ severity: "error", message }],
    error: message,
  };
}
