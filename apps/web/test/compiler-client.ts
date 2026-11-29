import { engineTimingSchema, type CompileEngine } from "@texfolia/contracts";
import {
  collectCompileArtifacts,
  encodeCompileHeaders,
  encodeCompileRequest,
} from "@texfolia/contracts/compiler";

// Compiles directly on the Go compiler, without the app's build coordinators.
export type Files = Record<string, string | Uint8Array<ArrayBuffer>>;

const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
  Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");

export async function compileOnCompiler(
  options: { files: Files; mainFile?: string; engine?: CompileEngine },
  compilerUrl = process.env.COMPILER_URL ?? "http://127.0.0.1:8080",
  token = process.env.COMPILER_TOKEN ?? "local-compiler-token",
) {
  const files: Record<string, string> = {};
  const blobs = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const [path, content] of Object.entries(options.files)) {
    const bytes =
      typeof content === "string" ? new TextEncoder().encode(content) : content;
    const digest = await hash(bytes);
    files[path] = digest;
    blobs.set(digest, bytes);
  }
  const response = await fetch(new URL("/compile", compilerUrl), {
    method: "POST",
    headers: {
      ...encodeCompileHeaders({
        id: crypto.randomUUID(),
        affinity: "script",
        timeoutMs: 60_000,
        priority: 0,
      }),
      Authorization: `Bearer ${token}`,
    },
    body: encodeCompileRequest({
      manifest: {
        engine: options.engine ?? "pdflatex",
        mainFile: options.mainFile ?? "main.tex",
        files,
      },
      blobs: [...blobs].map(([hash, content]) => ({
        hash,
        size: content.length,
        content,
      })),
    }).body,
  });
  if (!response.headers.get("Content-Type")?.startsWith("application/x-tar"))
    throw new Error(
      `Compiler returned ${response.status}: ${await response.text()}`,
    );
  return {
    ...(await collectCompileArtifacts(response.body!)),
    status: response.status,
    timing: engineTimingSchema.parse(
      JSON.parse(response.headers.get("X-Compile-Timing") ?? "null"),
    ),
  };
}
