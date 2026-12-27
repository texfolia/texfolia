import { afterAll, expect, test } from "bun:test";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";

import { sql } from "drizzle-orm";

import { createDb } from "./index";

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
