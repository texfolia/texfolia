import { Buffer } from "node:buffer";

import * as v from "valibot";

import type { Db } from "#/db";
import { withPrepaidCompile } from "#/features/billing/prepaid-compile.server";
import { prepaidPricing } from "#/features/billing/prepaid-pricing";
import {
  createCompilerEngine,
  createStickyCompilerFetch,
} from "#/features/builds/compiler";
import {
  inlineSourceSchema,
  maxInlineRequestBytes,
  maxInlineSourceBytes,
} from "#/features/builds/compiler-protocol";
import { checkCompileAdmission, withCompileUsage } from "#/features/builds/limits";
import type { LivePdf } from "#/features/builds/live-pdf";
import { HttpError } from "#/features/builds/types";
import {
  compileEngineSchema,
  defaultCompileEngine,
} from "#/features/compile/engines";
import { maxProjectFiles, sourcePathSchema } from "#/features/projects/path-policy";

import { readJsonBody } from "./json-body";
import { compileKeyOwner } from "./keys.server";

const uploadSchema = v.strictObject({
  mainFile: v.pipe(sourcePathSchema, v.endsWith(".tex")),
  engine: v.optional(compileEngineSchema, defaultCompileEngine),
  files: v.pipe(
    v.array(inlineSourceSchema),
    v.minLength(1),
    v.maxLength(maxProjectFiles),
  ),
});

const privateHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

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

export async function publicCompile(
  request: Request,
  db: Db,
  bindings: Pick<Env, "COMPILE_LIMIT" | "COMPILE_USAGE">,
) {
  let jobId: string | undefined;
  try {
    const userId = await compileKeyOwner(
      db,
      request.headers.get("Authorization"),
    );
    if (!userId) {
      return failure(401, "A valid Texfolia compile API key is required.", {
        "WWW-Authenticate": 'Bearer realm="Texfolia Compile"',
      });
    }
    if (
      request.headers
        .get("Content-Type")
        ?.split(";")[0]
        ?.trim()
        .toLowerCase() !== "application/json"
    )
      return failure(415, "Send the compile request as application/json.");
    if (Number(request.headers.get("Content-Length")) > maxInlineRequestBytes)
      return failure(413, "Compile request exceeds 16 MiB.");
    const upload = await readJsonBody(
      request,
      uploadSchema,
      maxInlineRequestBytes,
    );
    if (!upload.ok)
      return upload.tooLarge
        ? failure(413, "Compile request exceeds 16 MiB.")
        : failure(
            400,
            "Send a .tex mainFile and up to 1,000 files with relative paths and base64 content.",
          );
    const { mainFile, engine, files } = upload.data;
    const paths = new Set(files.map(({ path }) => path));
    if (paths.size !== files.length)
      return failure(400, "File paths must be unique.");
    for (const path of paths) {
      for (
        let slash = path.indexOf("/");
        slash !== -1;
        slash = path.indexOf("/", slash + 1)
      ) {
        if (paths.has(path.slice(0, slash)))
          return failure(400, "A file path cannot also name a directory.");
      }
    }
    if (!paths.has(mainFile))
      return failure(400, "Include the main document in files.");
    if (
      files.reduce(
        (bytes, file) => bytes + Buffer.byteLength(file.content, "base64"),
        0,
      ) >= maxInlineSourceBytes
    )
      return failure(413, "Project files must total less than 10 MiB.");

    const usageFor = (owner: string) => bindings.COMPILE_USAGE.getByName(owner);
    const plan = await usageFor(userId).planFor(userId);
    const pricing = prepaidPricing();
    jobId = crypto.randomUUID();
    const admission = await checkCompileAdmission(
      { userId, plan },
      bindings.COMPILE_LIMIT,
      usageFor,
      true,
      pricing ? "at-execution" : undefined,
    );
    if (!admission.ok)
      return failure(
        admission.status,
        admission.error,
        admission.retryAfter
          ? { "Retry-After": String(admission.retryAfter) }
          : undefined,
      );

    const compiler = createCompilerEngine({
      projectId: jobId,
      fetch: createStickyCompilerFetch({ projectId: jobId }),
    });
    const compile = pricing
      ? withPrepaidCompile(
          compiler,
          (operation) => operation(db),
          pricing,
          undefined,
          (usage, owner) => usageFor(owner).recordCompileSettlement(usage),
        )
      : withCompileUsage(compiler, usageFor);
    const output: { pdf?: LivePdf } = {};
    await compile(
      { engine, mainFile, inlineSources: files },
      {
        jobId,
        userId,
        plan,
        reservation: admission.reservation,
        signal: request.signal,
        attempt: 1,
        onPdf: (pdf) => {
          output.pdf = pdf;
        },
      },
    );
    if (!output.pdf) throw new Error("Compiler returned no PDF");
    return new Response(output.pdf.read(), {
      headers: {
        ...privateHeaders,
        "Content-Type": "application/pdf",
        "X-Texfolia-Exit-Code": "0",
      },
    });
  } catch (error) {
    if (error instanceof HttpError) {
      if (error.inlineFailure?.rawLog) {
        const { rawLog, exitCode } = error.inlineFailure;
        return new Response(rawLog, {
          status: error.status,
          headers: {
            ...privateHeaders,
            "Content-Type": "text/plain; charset=utf-8",
            ...(exitCode !== undefined
              ? { "X-Texfolia-Exit-Code": String(exitCode) }
              : {}),
          },
        });
      }
      const exitCode = error.inlineFailure?.exitCode;
      return failure(
        error.status,
        error.message,
        exitCode !== undefined
          ? { "X-Texfolia-Exit-Code": String(exitCode) }
          : undefined,
      );
    }
    console.error("Public compile failed", { jobId, error });
    return failure(
      503,
      "Texfolia's compiler is unavailable. Try again shortly.",
    );
  }
}
