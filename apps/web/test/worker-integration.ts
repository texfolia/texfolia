import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Miniflare } from "miniflare";

import { withBuildsFixture } from "./builds/miniflare";
import { bundleWorkerdModules } from "./harness";
import { testDatabase } from "./test-database";

export async function runWorkerIntegration({
  name,
  entryPoint,
}: {
  name: string;
  entryPoint: URL;
}) {
  const { connectionString } = await testDatabase();
  const modules = await bundleWorkerdModules(entryPoint);
  const directory = await mkdtemp(join(tmpdir(), `texfolia-${name}-`));
  const buildRequests: { method: string; path: string }[] = [];
  const runtime = new Miniflare({
    ...withBuildsFixture(
      {
        name: `${name}-test`,
        modules,
        compatibilityDate: "2026-10-31",
        compatibilityFlags: ["nodejs_compat", "enable_nodejs_fs_module"],
        durableObjects: {
          COLLABORATION: { className: "ProjectCollaboration", useSQLite: true },
        },
        r2Buckets: ["SOURCES"],
        hyperdrives: { HYPERDRIVE: connectionString },
      },
      (request: Request) => {
        const path = new URL(request.url).pathname;
        assert(
          (request.method === "POST" &&
            /^\/projects\/[^/]+\/changed$/.test(path)) ||
            (request.method === "DELETE" &&
              /^\/projects\/[^/]+\/build$/.test(path)),
          `Unexpected build request: ${request.method} ${path}`,
        );
        buildRequests.push({ method: request.method, path });
        return new Response(null, { status: 204 });
      },
    ),
    resourcePersistencePath: directory,
  });
  try {
    const response = await runtime.dispatchFetch((await runtime.ready).origin, {
      method: "POST",
    });
    const result = await response.text();
    assert.equal(response.status, 200, result);
    assert(
      buildRequests.some((request) => request.method === "POST"),
      "Source changes must invalidate builds through the binding",
    );
    assert(
      buildRequests.some((request) => request.method === "DELETE"),
      "Project deletion must clean builds through the binding",
    );
    console.log(result);
  } finally {
    await runtime.dispose();
    await rm(directory, { recursive: true, force: true });
  }
}
