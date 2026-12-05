// An isolated Postgres database for integration tests.
//
// With no configuration, each test process gets a database of its own on the
// local development server (`bun run infra:start`): created empty, given the
// current schema, and dropped when the process exits. Tests never touch the
// development database, and nothing needs to be set.
//
// INTEGRATION_DATABASE_URL names a prepared database instead (CI uses one,
// with the schema already pushed). Either way the server must be on this
// machine and the database name must contain "test", so a mistyped or
// leftover production URL can never receive test writes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { createDb } from "@texfolia/db";
import { sql } from "drizzle-orm";

import { assertLocalUrl } from "../../../scripts/local-environment.mts";

/** The compose `db` service: local-only credentials, bound to loopback. */
const composeServer = "postgres://postgres:postgres@127.0.0.1:5432/postgres";
const prefix = "texfolia_test_auto_";
/** Databases left by a killed run are dropped once they're this old. */
const staleAfterMs = 6 * 60 * 60 * 1000;
const packagesDb = fileURLToPath(
  new URL("../../../packages/db/", import.meta.url),
);
const dropScript = fileURLToPath(
  new URL("./drop-test-database.ts", import.meta.url),
);

let created: Promise<{
  connectionString: string;
  db: ReturnType<typeof createDb>;
}>;

export function testDatabase() {
  created ??= open();
  return created;
}

async function open() {
  const configured = process.env.INTEGRATION_DATABASE_URL;
  if (configured) {
    checkTestUrl(configured, "INTEGRATION_DATABASE_URL");
    return { connectionString: configured, db: createDb(configured) };
  }

  // The server tests create their databases on: the configured development
  // database's server, or the compose default.
  const server = new URL(process.env.DATABASE_URL || composeServer);
  assertLocalUrl(server.href, "DATABASE_URL");
  server.pathname = "/postgres";
  const admin = createDb(server.href);
  try {
    await admin.execute(sql`select 1`);
  } catch (error) {
    await admin.$client.end();
    const code = (error as { cause?: { code?: string } }).cause?.code;
    throw new Error(
      code === "28P01" || code === "28000"
        ? // A data volume keeps the role it was created with, even after
          // compose.yaml changes.
          `The local Postgres at ${server.host} rejected user "${server.username}". Its data volume was probably created with other credentials. Set DATABASE_URL to the ones it uses, or recreate it with \`docker compose rm -sf db && docker volume rm texfolia_pgdata && bun run infra:start\` (this deletes local data).`
        : `Integration tests need the local Postgres at ${server.host}. Start it with \`bun run infra:start\`.`,
      { cause: error },
    );
  }

  const now = Date.now();
  const name = `${prefix}${now.toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
  try {
    await sweepStale(admin, now);
    await admin.execute(sql.raw(`create database "${name}"`));
  } finally {
    await admin.$client.end();
  }

  const url = new URL(server);
  url.pathname = `/${name}`;
  const connectionString = url.href;
  process.once("exit", () => {
    spawnSync(process.execPath, [dropScript, server.href, name], {
      stdio: "inherit",
    });
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => process.exit(130));

  const push = spawnSync(
    process.execPath,
    ["run", "drizzle-kit", "push", "--force"],
    {
      cwd: packagesDb,
      env: { ...process.env, DATABASE_URL: connectionString },
      encoding: "utf8",
    },
  );
  assert.equal(
    push.status,
    0,
    `Applying the schema to ${name} failed:\n${push.stdout}${push.stderr}`,
  );
  return { connectionString, db: createDb(connectionString) };
}

function checkTestUrl(value: string, name: string) {
  assertLocalUrl(value, name);
  assert(
    new URL(value).pathname.includes("test"),
    `${name} must name a database with "test" in its name.`,
  );
}

async function sweepStale(admin: ReturnType<typeof createDb>, now: number) {
  const rows = await admin.execute<{ datname: string }>(
    sql`select datname from pg_database where datname like ${`${prefix}%`}`,
  );
  for (const { datname } of rows.rows) {
    const stamp = Number.parseInt(
      datname.slice(prefix.length).split("_")[0] ?? "",
      36,
    );
    if (Number.isFinite(stamp) && now - stamp > staleAfterMs)
      await admin.execute(
        sql.raw(`drop database if exists "${datname}" with (force)`),
      );
  }
}
