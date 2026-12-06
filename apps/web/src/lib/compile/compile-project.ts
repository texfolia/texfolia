import {
  type CompilePassMode,
  compilePassModeSchema,
  type Diagnostic,
  diagnosticSchema,
} from "@texfolia/contracts";
import * as v from "valibot";

import { trackCompilePreview } from "./compile-telemetry";
import type { ProjectBuildEvents } from "./project-build-events";

const failure = v.object({ error: v.string(), log: v.optional(v.string()) });
const submission = v.object({
  id: v.pipe(v.string(), v.uuid()),
  revision: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  statusUrl: v.string(),
  previewUrl: v.optional(v.string()),
  sourceRevision: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  serverMs: v.optional(v.pipe(v.number(), v.finite(), v.minValue(0))),
});
const status = v.variant("status", [
  v.object({ id: v.pipe(v.string(), v.uuid()), status: v.literal("queued") }),
  v.object({ id: v.pipe(v.string(), v.uuid()), status: v.literal("running") }),
  v.object({
    id: v.pipe(v.string(), v.uuid()),
    status: v.literal("succeeded"),
    revision: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
    artifactUrl: v.string(),
    log: v.string(),
    diagnostics: v.optional(v.array(diagnosticSchema)),
    passMode: v.optional(compilePassModeSchema),
    needsConvergence: v.optional(v.boolean()),
  }),
  v.object({
    id: v.pipe(v.string(), v.uuid()),
    status: v.literal("failed"),
    error: v.string(),
    log: v.string(),
    diagnostics: v.optional(v.array(diagnosticSchema)),
  }),
]);

// What the compiler read in the build's whole log comes with the result; the log
// itself is read on demand.
type CompileResult =
  | {
      pdf: File;
      diagnostics: Diagnostic[];
      jobId: string;
      revision: number | undefined;
    }
  | { error: string; diagnostics: Diagnostic[]; limited?: boolean };

async function failureResult(response: Response) {
  const result = v.safeParse(failure, await response.json().catch(() => null));
  return {
    error: result.success ? result.output.error : "Compilation failed",
    diagnostics: [] as Diagnostic[],
    // Usage limits and fair-use caps reject the submission with 429.
    ...(response.status === 429 ? { limited: true } : {}),
  };
}

type TerminalStatus = Extract<
  v.InferOutput<typeof status>,
  { status: "succeeded" | "failed" }
>;

function waitForCompletion(options: {
  events: ProjectBuildEvents;
  jobId: string;
  revision?: number;
  statusUrl: string;
  signal: AbortSignal;
  onNotified?: () => void;
}): Promise<TerminalStatus> {
  const { events, jobId, statusUrl, signal } = options;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    let revision = options.revision;
    let settled = false;
    let checking = false;
    let terminalNotified = false;
    let unsubscribe = () => {};
    const cleanup = () => {
      settled = true;
      unsubscribe();
      signal.removeEventListener("abort", abort);
    };
    const finish = (result: TerminalStatus) => {
      if (settled) return;
      cleanup();
      resolve(result);
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    // A terminal notification reconciles the web job record before PDF access.
    // During an outage, make one recovery read and otherwise await the reconnect.
    const check = async () => {
      if (checking || settled) return;
      checking = true;
      const completing = terminalNotified;
      try {
        const response = await fetch(statusUrl, { signal });
        if (!response.ok) {
          if (!terminalNotified && response.status >= 500) return;
          const result = await failureResult(response);
          finish({ id: jobId, status: "failed", log: "", ...result });
          return;
        }
        const result = v.parse(status, await response.json());
        if (result.id !== jobId) throw new Error("Invalid compiler job ID");
        if (result.status === "succeeded" || result.status === "failed")
          finish(result);
        else if (completing) {
          cleanup();
          reject(
            new Error("Compiler status did not match its completion event"),
          );
        }
      } catch (error) {
        if (!settled && (terminalNotified || signal.aborted)) {
          cleanup();
          reject(error);
        }
      } finally {
        checking = false;
        if (!settled && !completing && terminalNotified) void check();
      }
    };
    signal.addEventListener("abort", abort, { once: true });
    unsubscribe = events.subscribe((event) => {
      if (settled) return;
      if (event.kind === "disconnected") {
        void check();
        return;
      }
      if (event.kind !== "snapshot") return;
      const { current, latestBuild } = event.snapshot;
      const matching = [current, latestBuild].find(
        (build) => build?.id === jobId,
      );
      if (matching) {
        if (revision !== undefined && matching.revision !== revision) return;
        revision = matching.revision;
      }
      if (
        current &&
        current.id !== jobId &&
        revision !== undefined &&
        current.revision > revision
      ) {
        finish({
          id: jobId,
          status: "failed",
          error: "Compilation superseded by a newer revision",
          log: "",
        });
        return;
      }
      if (matching?.status === "succeeded" || matching?.status === "failed") {
        if (!terminalNotified) options.onNotified?.();
        terminalNotified = true;
        if (matching.status === "succeeded" && matching.log !== undefined) {
          finish({
            id: jobId,
            status: "succeeded",
            revision: matching.revision,
            log: matching.log,
            diagnostics: matching.diagnostics,
            passMode: matching.passMode,
            needsConvergence: matching.needsConvergence,
            artifactUrl: `${statusUrl}&artifact=pdf`,
          });
          return;
        }
        if (
          matching.status === "failed" &&
          matching.error !== undefined &&
          matching.log !== undefined
        ) {
          finish({
            id: jobId,
            status: "failed",
            error: matching.error,
            log: matching.log,
            diagnostics: matching.diagnostics,
          });
          return;
        }
        void check();
      }
    });
    if (settled) unsubscribe();
    // An uncertain submission has no accepted revision to await in the stream.
    if (options.revision === undefined) void check();
  });
}

export async function requestCompilation(options: {
  projectId: string;
  events: ProjectBuildEvents;
  mainFile: string;
  metadataVersion?: string;
  signal: AbortSignal;
  startedAt?: number;
  lastEditAt?: number | null;
  clean?: boolean;
  fast?: boolean;
  auto?: boolean;
  editorVersion?: { editorId: string; sequence: number };
  onPreview?: (preview: {
    pdf: File;
    jobId: string;
    revision: number | undefined;
  }) => void;
}): Promise<CompileResult> {
  const { projectId, mainFile, signal } = options;
  const startedAt = options.startedAt ?? performance.now();
  const jobId = crypto.randomUUID();
  const requestSentMs = performance.now() - startedAt;
  const response = await fetch(
    `/api/compile/${encodeURIComponent(projectId)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Compilation-Id": jobId,
        "X-Clean-Build": options.clean ? "1" : "0",
        ...(options.fast && !options.clean ? { "X-Fast-Preview": "1" } : {}),
        "X-Auto-Compile": options.auto ? "1" : "0",
        ...(options.metadataVersion
          ? { "X-Source-Metadata": options.metadataVersion }
          : {}),
        ...(options.editorVersion
          ? {
              "X-Editor-Id": options.editorVersion.editorId,
              "X-Editor-Sequence": String(options.editorVersion.sequence),
            }
          : {}),
      },
      // The compiler reads the project as saved.
      body: JSON.stringify({ mainFile }),
      signal,
    },
  );
  if (!response.ok) return failureResult(response);
  const { id, revision, statusUrl, previewUrl, serverMs } = v.parse(
    submission,
    await response.json(),
  );
  if (id !== jobId) throw new Error("Invalid compiler job ID");
  signal.throwIfAborted();
  const submittedAt = performance.now();
  let notifiedAt: number | undefined;
  let completedPassMode: CompilePassMode | undefined;
  let completedConverged: boolean | undefined;
  const completion = waitForCompletion({
    events: options.events,
    jobId,
    revision,
    statusUrl,
    signal,
    onNotified: () => {
      notifiedAt = performance.now();
    },
  }).then((terminal) => {
    if (terminal.status === "succeeded") {
      completedPassMode = terminal.passMode;
      completedConverged =
        terminal.needsConvergence === undefined
          ? undefined
          : !terminal.needsConvergence;
    }
    return terminal;
  });
  const readPdf = async (response: Response, downloadAt: number) => {
    if (!response.ok || !response.body) return null;
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let firstPdfByteMs: number | undefined;
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value.length) continue;
        firstPdfByteMs ??= performance.now() - startedAt;
        size += value.length;
        if (size > 20 * 1024 * 1024) throw new Error("PDF exceeds 20 MiB");
        chunks.push(new Uint8Array(value));
      }
    } finally {
      void reader.cancel().catch(() => {});
    }
    if (!size) return null;
    const file = new File(chunks, "output.pdf", { type: "application/pdf" });
    trackCompilePreview({
      file,
      statusUrl,
      startedAt,
      firstPdfByteMs,
      completion,
      lastEditAt: options.lastEditAt ?? null,
      submissionMs: submittedAt - startedAt,
      pollingMs: downloadAt - submittedAt,
      downloadMs: performance.now() - downloadAt,
      requestSentMs,
      serverMs,
      notifiedAt: () => notifiedAt,
      passMode: () => completedPassMode,
      converged: () => completedConverged,
    });
    return file;
  };
  const previewController = new AbortController();
  const downloadPreview = async (url: string) => {
    const downloadAt = performance.now();
    return readPdf(
      await fetch(url, {
        signal: AbortSignal.any([signal, previewController.signal]),
      }),
      downloadAt,
    );
  };
  const preview = previewUrl
    ? downloadPreview(previewUrl)
        .then((pdf) => {
          if (pdf && !signal.aborted && !previewController.signal.aborted)
            options.onPreview?.({ pdf, jobId, revision });
          return pdf;
        })
        .catch(() => null)
    : Promise.resolve(null);
  const [result, streamedPdf] = await Promise.all([
    completion,
    preview,
  ]).finally(() => previewController.abort());
  signal.throwIfAborted();
  switch (result.status) {
    case "failed":
      return { error: result.error, diagnostics: result.diagnostics ?? [] };
    case "succeeded": {
      if (streamedPdf)
        return {
          pdf: streamedPdf,
          diagnostics: result.diagnostics ?? [],
          jobId,
          revision: result.revision ?? revision,
        };
      const downloadAt = performance.now();
      const pdf = await fetch(result.artifactUrl, { signal });
      if (!pdf.ok) return failureResult(pdf);
      const file = await readPdf(pdf, downloadAt);
      if (!file)
        return {
          error: "The compiler returned an empty PDF",
          diagnostics: result.diagnostics ?? [],
        };
      return {
        pdf: file,
        diagnostics: result.diagnostics ?? [],
        jobId,
        revision: result.revision ?? revision,
      };
    }
  }
}
