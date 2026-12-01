import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readdir } from "node:fs/promises";
import { builtinModules } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { createDb } from "@texfolia/db";
import { build } from "esbuild";

export const oauthFixtureBindings: Record<string, string> = Object.fromEntries(
  ["GITHUB", "GOOGLE", "GITLAB", "MICROSOFT"].flatMap((provider) => [
    [`${provider}_CLIENT_ID`, "fixture"],
    [`${provider}_CLIENT_SECRET`, "fixture"],
  ]),
);

export function requireTestDb(
  message = "Set INTEGRATION_DATABASE_URL to an isolated Postgres test database",
) {
  const connectionString = process.env.INTEGRATION_DATABASE_URL;
  assert(
    connectionString && new URL(connectionString).pathname.includes("test"),
    message,
  );
  return { connectionString, db: createDb(connectionString) };
}

export async function reserveLocalPort() {
  const reservation = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(),
  });
  const port = reservation.port;
  await reservation.stop(true);
  assert(port);
  return { port, origin: `http://127.0.0.1:${port}` };
}

export function signSessionCookieValue(secret: string, token: string) {
  const signature = createHmac("sha256", secret).update(token).digest("base64");
  return encodeURIComponent(`${token}.${signature}`);
}

export function signSessionCookieHeader(secret: string, token: string) {
  return `better-auth.session_token=${signSessionCookieValue(secret, token)}`;
}

export async function builtServerWorkerOptions({
  name,
  connectionString,
  bindings,
  serverRoot = new URL("../dist/server/", import.meta.url).pathname,
  clientDirectory = new URL("../dist/client/", import.meta.url).pathname,
}: {
  name: string;
  connectionString: string;
  bindings: Record<string, string>;
  serverRoot?: string;
  clientDirectory?: string;
}) {
  const filenames = await readdir(serverRoot, { recursive: true });
  return {
    name,
    modules: filenames
      .filter((path) => path.endsWith(".js"))
      .sort((a, b) =>
        a === "index.js" ? -1 : b === "index.js" ? 1 : a.localeCompare(b),
      )
      .map((path) => ({
        type: "ESModule" as const,
        path: join(serverRoot, path),
      })),
    modulesRoot: serverRoot,
    compatibilityDate: "2026-10-31",
    compatibilityFlags: ["nodejs_compat"],
    assets: {
      directory: clientDirectory,
      routerConfig: { has_user_worker: true },
    },
    durableObjects: {
      COLLABORATION: { className: "ProjectCollaboration", useSQLite: true },
      ACCOUNT_SETTINGS: { className: "AccountSettings", useSQLite: true },
    },
    r2Buckets: ["SOURCES"],
    hyperdrives: { HYPERDRIVE: connectionString },
    bindings,
  };
}

export async function bundleWorkerdScript(entryPoint: URL | string) {
  const entry =
    entryPoint instanceof URL ? fileURLToPath(entryPoint) : entryPoint;
  const bundled = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    conditions: ["workerd"],
    banner: {
      js: 'import { createRequire } from "node:module"; const require = createRequire("file:///worker.js");',
    },
    external: [
      ...builtinModules,
      "node:*",
      "cloudflare:workers",
      "cloudflare:sockets",
      "#tanstack-router-entry",
      "#tanstack-start-entry",
      "tanstack-start-manifest:v",
    ],
    define: { "import.meta.env.DEV": "false" },
  });
  const script = bundled.outputFiles[0]?.text;
  assert(script);
  return script;
}
