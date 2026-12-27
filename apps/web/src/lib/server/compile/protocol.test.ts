import { describe, expect, test } from "bun:test";

import { classifyCompileOutcome, parseCompilerResponse } from "./protocol";

describe("compile outcome classification and response parsing", () => {
  test("bills actual compiler time for success, user LaTeX failure, timeout, and post-start cancellation; excludes infra & queue failures", () => {
    expect(classifyCompileOutcome(200, 1200)).toEqual({
      outcome: "succeeded",
      billable: true,
    });
    expect(classifyCompileOutcome(422, 900)).toEqual({
      outcome: "latex_error",
      billable: true,
    });
    expect(classifyCompileOutcome(408, 60_000)).toEqual({
      outcome: "timeout",
      billable: true,
    });
    expect(classifyCompileOutcome(413, 3200)).toEqual({
      outcome: "output_too_large",
      billable: true,
    });
    expect(classifyCompileOutcome(409, 1500)).toEqual({
      outcome: "cancelled",
      billable: true,
    });
    expect(classifyCompileOutcome(409, 0)).toEqual({
      outcome: "cancelled",
      billable: false,
    });
    expect(classifyCompileOutcome(503, 0)).toEqual({
      outcome: "queue_unavailable",
      billable: false,
    });
    expect(classifyCompileOutcome(500, 400)).toEqual({
      outcome: "infra_error",
      billable: false,
    });
  });

  test("extracts compileMs and excludes queue waitMs from headers", async () => {
    const res = new Response(JSON.stringify({ error: "Cancelled" }), {
      status: 409,
      headers: {
        "Content-Type": "application/json",
        "X-Compile-Timing": JSON.stringify({ compileMs: 2450 }),
        "X-Compile-Placement": JSON.stringify({ waitMs: 8000 }),
      },
    });
    const parsed = await parseCompilerResponse(res);
    expect(parsed.outcome).toBe("cancelled");
    expect(parsed.billable).toBe(true);
    expect(parsed.compileMs).toBe(2450);
    expect(parsed.queueWaitMs).toBe(8000);
  });

  test("says why a project was refused before an engine ran", async () => {
    const result = JSON.stringify({
      log: "",
      diagnostics: [],
      files: [],
      error: "Project exceeds 10 MiB",
      timing: { compileMs: null },
    });
    const entry = new Uint8Array(1024);
    const encoder = new TextEncoder();
    encoder.encodeInto("result.json", entry);
    encoder.encodeInto(result.length.toString(8), entry.subarray(124));
    encoder.encodeInto(result, entry.subarray(512));
    const parsed = await parseCompilerResponse(
      new Response(entry, {
        status: 413,
        headers: { "Content-Type": "application/x-tar" },
      }),
    );
    expect(parsed.error).toBe("Project exceeds 10 MiB");
    expect(parsed.compileMs).toBe(0);
  });
});
