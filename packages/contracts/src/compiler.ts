// The compile wire between the web app and the Go compiler in apps/compiler.
//
// Request: a JSON job naming a project, its engine and main file. The compiler
// reads the project's saved sources from Postgres and R2 itself. Response: a
// tar archive of `output.pdf`, then `result.json` listing every output the
// compiler saved to R2. A failed compile answers 408, 413 or 422 with
// `result.json` and its log. Any other failure is a JSON `CompileRejection`.
import { z } from "zod";

import { collectEntry, readArchive, type ArchiveSink } from "./archive";
import { maxPdfBytes } from "./builds";
import { compileEngineSchema } from "./engines";

export const maxCompileTimeoutMs = 300_000;
export const compileArchiveType = "application/x-tar";
// The PDF and archive overhead.
const maxResponseBytes = 24 * 1024 * 1024;
// The bounded log and up to 1,024 saved outputs.
const maxResultBytes = 4 * 1024 * 1024;

export const compileHeaders = {
  id: "X-Compile-Id",
  timeoutMs: "X-Compile-Timeout-Ms",
  priority: "X-Compile-Priority",
  placement: "X-Compile-Placement",
  timing: "X-Compile-Timing",
} as const;

export const compileIdSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
const headerInt = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

/** Everything about a compile besides what to build, carried in headers. */
export const compileOptionsSchema = z.object({
  /** Names the compile for cancelling, and the folder its outputs are saved in. */
  id: compileIdSchema,
  timeoutMs: headerInt(1, maxCompileTimeoutMs),
  /** Only orders waiting compiles; higher goes first. */
  priority: headerInt(0, 9),
});
export type CompileOptions = z.infer<typeof compileOptionsSchema>;

/** What to build: a project as it is saved. */
export const compileJobSchema = z.object({
  projectId: compileIdSchema,
  engine: compileEngineSchema,
  mainFile: z.string(),
  /** Ignore the build cache. */
  clean: z.boolean().optional(),
});
export type CompileJob = z.infer<typeof compileJobSchema>;

export const savedOutputSchema = z.object({
  path: z.string(),
  key: z.string(),
  sizeBytes: z.number().int().nonnegative(),
});
export type SavedOutput = z.infer<typeof savedOutputSchema>;

export const compileResultSchema = z.object({
  error: z.string().optional(),
  log: z.string(),
  pdf: z.string().optional(),
  /** Every output, saved to the artifacts bucket before this result was sent. */
  files: z.array(savedOutputSchema),
});
export type CompileResult = z.infer<typeof compileResultSchema>;

export const compileRejectionSchema = z.object({
  error: z.string(),
  code: z.enum([
    "invalid",
    "cancelled",
    "saturated",
    "unavailable",
    "internal",
  ]),
});
export type CompileRejection = z.infer<typeof compileRejectionSchema>;

/** Where a compile ran. */
export const compilePlacementSchema = z.object({
  container: z.string(),
  /** `affinity` reused the project's sources; `spare` started from nothing. */
  outcome: z.enum(["affinity", "spare"]),
  waitMs: z.number().finite().nonnegative(),
});
export type CompilePlacement = z.infer<typeof compilePlacementSchema>;

export function encodeCompileHeaders(options: CompileOptions) {
  return {
    "Content-Type": "application/json",
    [compileHeaders.id]: options.id,
    [compileHeaders.timeoutMs]: String(options.timeoutMs),
    [compileHeaders.priority]: String(options.priority),
  };
}

export function readCompilePlacement(headers: Headers) {
  const raw = headers.get(compileHeaders.placement);
  if (!raw) return null;
  try {
    const parsed = compilePlacementSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function readCompileRejection(
  response: Response,
): Promise<CompileRejection | null> {
  const parsed = compileRejectionSchema.safeParse(
    await response.json().catch(() => null),
  );
  return parsed.success ? parsed.data : null;
}

const discard: ArchiveSink = { write: () => {} };

/**
 * Streams the PDF into `pdf` as the compiler sends it, then returns the result
 * that lists the saved outputs.
 */
export async function readCompileResponse(
  body: ReadableStream<Uint8Array>,
  pdf?: (size: number) => ArchiveSink | Promise<ArchiveSink>,
): Promise<CompileResult> {
  let first = true;
  let streamed = false;
  let result: CompileResult | undefined;
  await readArchive(body, {
    maxBytes: maxResponseBytes,
    open: async ({ name, size }) => {
      const leading = first;
      first = false;
      if (name === "output.pdf") {
        if (!leading) throw new Error("The compiler must send the PDF first");
        if (!size) throw new Error("The compiler returned an empty PDF");
        if (size > maxPdfBytes) throw new Error("The PDF exceeds 20 MiB");
        streamed = true;
        return (await pdf?.(size)) ?? discard;
      }
      if (name !== "result.json") return discard;
      if (size > maxResultBytes)
        throw new Error("The compiler result exceeds its limit");
      return collectEntry(size, (bytes) => {
        result = compileResultSchema.parse(
          JSON.parse(new TextDecoder().decode(bytes)),
        );
      });
    },
  });
  if (!result) throw new Error("The compiler returned no result");
  if (streamed !== (result.pdf !== undefined))
    throw new Error("The compiler result does not match its PDF");
  return result;
}

export {
  collectArchive,
  readArchive,
  writeArchive,
  type ArchiveSink,
} from "./archive";
