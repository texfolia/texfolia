import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { unknownEngineTiming } from "~/lib/compile/telemetry-schema";

import { createBuildsRuntime } from "../../server/builds/runtime.testing";
import type { Plan } from "./limits";

const source = { mainFile: "main.tex" };
const output = {
  pdf: new TextEncoder().encode("%PDF-1.5"),
  log: "ok",
  timing: { ...unknownEngineTiming, compileMs: 300_000 },
};
async function completed(
  runtime: ReturnType<typeof createBuildsRuntime>,
  projectId: string,
  id: string,
) {
  const core = runtime.coordinator(projectId);
  for (let i = 0; i < 300; i++) {
    const job = await core.get(id);
    if (job?.status === "succeeded") return;
    if (job?.status === "failed") throw new Error(job.error);
    await Bun.sleep(10);
  }
  throw new Error("Compilation did not complete");
}

test("Free rate limits follow user IDs across projects; paid users bypass them", async () => {
  const root = await mkdtemp(join(tmpdir(), "compile-admission-"));
  const engine = async () => ({
    ...output,
    timing: { ...output.timing, compileMs: 1 },
  });
  const runtime = createBuildsRuntime({
    path: join(root, "state.sqlite"),
    projectEngine: () => engine,
  });
  try {
    const a = crypto.randomUUID(),
      b = crypto.randomUUID(),
      c = crypto.randomUUID();
    const submit = (projectId: string, userId: string, plan: Plan = "free") =>
      runtime.submit(projectId, source, { userId, plan });

    expect((await submit(a, "alice")).ok).toBe(true);
    expect((await submit(c, "alice")).ok).toBe(true);
    expect(await submit(b, "alice")).toMatchObject({
      ok: false,
      status: 429,
      retryAfter: 10,
      error:
        "You're compiling quickly. Please try again in a few seconds. Compare plans to upgrade.",
    });
    expect((await submit(b, "bob")).ok).toBe(true);

    for (const plan of ["pro", "team"] as const) {
      for (let i = 0; i < 4; i++)
        expect((await submit(b, plan, plan)).ok).toBe(true);
    }
  } finally {
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("fair use is shared across projects, logged, and survives runtime restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "compile-fair-use-"));
  const path = join(root, "state.sqlite");
  const engine = async () => output;
  const options = { path, projectEngine: () => engine };
  let runtime = createBuildsRuntime(options);
  const log = spyOn(console, "info");
  try {
    const project = crypto.randomUUID(),
      other = crypto.randomUUID();
    const first = crypto.randomUUID(),
      second = crypto.randomUUID();
    const submit = (projectId: string, userId: string, id?: string) =>
      runtime.submit(projectId, source, {
        userId,
        id: id ?? crypto.randomUUID(),
        plan: "pro",
      });

    expect((await submit(project, "alice", first)).ok).toBe(true);

    await completed(runtime, project, first);

    expect((await submit(other, "alice", second)).ok).toBe(true);

    await completed(runtime, other, second);
    await runtime.close();
    runtime = createBuildsRuntime(options);
    const denied = await submit(project, "alice");

    expect(denied).toMatchObject({
      ok: false,
      status: 429,
      error:
        "You've been compiling frequently. Please try again in a little while.",
    });
    expect(denied.ok ? 0 : denied.retryAfter).toBeGreaterThan(3500);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "compile_fair_use_hit",
        userId: "alice",
        plan: "pro",
      }),
    );
    expect((await submit(project, "bob")).ok).toBe(true);
  } finally {
    log.mockRestore();
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});
