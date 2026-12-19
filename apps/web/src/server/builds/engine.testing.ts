import { logPath, pdfPath } from "../../lib/builds/artifacts";
import { LivePdf } from "../../lib/builds/live-pdf";
import type { Engine, ObjectStore } from "../../lib/builds/types";

type Outputs = {
  pdf: Uint8Array;
  log: string;
  diagnostics?: Awaited<ReturnType<Engine>>["diagnostics"];
  timing: Awaited<ReturnType<Engine>>["timing"];
  passMode?: Awaited<ReturnType<Engine>>["passMode"];
  needsConvergence?: boolean;
  files?: Record<string, Uint8Array>;
};

/** An engine that may return its outputs instead of saving them. */
export type TestEngine = (
  ...parameters: Parameters<Engine>
) => Promise<Awaited<ReturnType<Engine>> | Outputs>;

/** Saves what a test engine returns, as the compiler saves its outputs. */
export function savedOutputs(
  engine: TestEngine,
  store: Pick<ObjectStore, "create">,
  projectId: string,
): Engine {
  return async (input, context) => {
    const output = await engine(input, context);
    if (!("pdf" in output)) return output;
    const folder = `projects/${projectId}/builds/${crypto.randomUUID()}/`;
    const files: Awaited<ReturnType<Engine>>["files"] = [];
    const save = async (path: string, bytes: Uint8Array) => {
      await store.create(folder + path, bytes);
      files.push({ path, key: folder + path, sizeBytes: bytes.byteLength });
    };
    const pdf = new LivePdf();
    context.onPdf?.(pdf);
    pdf.write(output.pdf);
    await save(pdfPath(input.mainFile), output.pdf);
    pdf.complete();
    for (const [path, content] of Object.entries(output.files ?? {}))
      if (path !== pdfPath(input.mainFile)) await save(path, content);
    if (!output.files?.[logPath(input.mainFile)])
      await save(logPath(input.mainFile), new TextEncoder().encode(output.log));
    return {
      sizeBytes: output.pdf.byteLength,
      log: output.log,
      diagnostics: output.diagnostics ?? [],
      omittedDiagnostics: {},
      timing: output.timing,
      passMode: output.passMode,
      needsConvergence: output.needsConvergence,
      files,
    };
  };
}
