import { afterAll, expect, spyOn, test } from "bun:test";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";

import { sql } from "drizzle-orm";
import { Client } from "pg";

import { createDb } from "./index";
import { DATABASE_URL, runDbTests } from "./testing";

let connections = 0;
const refusing = createServer((socket) => {
  connections++;
  socket.destroy();
}).listen(0, "localhost");
await once(refusing, "listening");
afterAll(() => refusing.close());

test("a database connects once, at its first query", async () => {
  const { port } = refusing.address() as AddressInfo;
  const db = await createDb(`postgres://nobody@localhost:${port}/none`);
  expect(connections).toBe(0);
  const results = await Promise.allSettled([
    db.execute(sql`select 1`),
    db.execute(sql`select 2`),
  ]);
  expect(results.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
  expect(connections).toBe(1);
  await db.$client.end();
});

test("a database that was never used can end", async () => {
  const db = await createDb("postgres://nobody@localhost:1/none");
  await db.$client.end();
});

test.skipIf(!runDbTests)("queries on one connection take turns", async () => {
  const db = await createDb(DATABASE_URL);
  const { query } = Client.prototype;
  let running = 0;
  let most = 0;
  const spy = spyOn(Client.prototype, "query").mockImplementation(
    async function (this: Client, ...args: unknown[]) {
      most = Math.max(most, ++running);
      try {
        return await Reflect.apply(query, this, args);
      } finally {
        running--;
      }
    } as Client["query"],
  );
  const results = await Promise.allSettled([
    db.execute(sql`select 1 / 0`),
    db.execute(sql`select pg_sleep(0.05), 'slow' as answer`),
    db.execute(sql`select 'fast' as answer`),
  ]);
  spy.mockRestore();
  await db.$client.end();
  expect(
    results.map((result) =>
      result.status === "fulfilled" ? result.value.rows[0]?.answer : "failed",
    ),
  ).toEqual(["failed", "slow", "fast"]);
  expect(most).toBe(1);
});
