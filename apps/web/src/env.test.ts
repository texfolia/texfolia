import { expect, test } from "bun:test";

import * as v from "valibot";

import schema from "../env";

const server = v.object(schema.server);
const local = {
  DATABASE_URL: "postgres://localhost/texfolia",
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: "x".repeat(32),
};

test("the local example validates and documents every server setting", async () => {
  const example = await Bun.file(
    new URL("../.env.example", import.meta.url),
  ).text();
  const settings = Object.fromEntries(
    [...example.matchAll(/^([A-Z_0-9]+)=(.*)$/gm)].map(([, key, value]) => [
      key,
      value,
    ]),
  );

  expect(v.is(server, settings)).toBe(true);

  for (const name of Object.keys(schema.server))
    expect(example).toMatch(new RegExp(`^(?:# )?${name}=`, "m"));

  expect(Object.keys(schema.client)).toEqual([]);
});

test("server settings require an auth URL and a nonblank 32-character secret", () => {
  expect(v.is(server, local)).toBe(true);
  expect(v.is(server, {})).toBe(false);
  expect(v.is(server, { ...local, BETTER_AUTH_SECRET: "" })).toBe(false);
  expect(v.is(server, { ...local, BETTER_AUTH_URL: "invalid" })).toBe(false);
  expect(v.is(server, { ...local, BETTER_AUTH_SECRET: " ".repeat(32) })).toBe(
    false,
  );
  expect(v.is(server, { ...local, BETTER_AUTH_SECRET: "x".repeat(31) })).toBe(
    false,
  );
});

test("a PostgreSQL database URL is required", () => {
  for (const DATABASE_URL of [undefined, "", "invalid", "https://example.com"])
    expect(v.is(server, { ...local, DATABASE_URL })).toBe(false);

  expect(
    v.is(server, { ...local, DATABASE_URL: "postgresql://localhost/db" }),
  ).toBe(true);
});

test("compiler configuration validates each target in a list", () => {
  const valid = (COMPILER_URL: string) =>
    v.is(server, { ...local, COMPILER_URL });

  expect(valid("http://localhost:8080")).toBe(true);
  expect(valid("https://a.example, https://b.example")).toBe(true);
  expect(valid("https://a.example, invalid")).toBe(false);
});
