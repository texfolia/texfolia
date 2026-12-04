import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { texFmtConfigKeys } from "@texfolia/fmt";
import { Ajv } from "ajv";
import { parse } from "smol-toml";

import schema from "../schemas/texfolia.schema.json";
import type { ParseConfigResult } from "./config.js";

// The fixtures in test/config are shared with the Rust parser's tests
// (crates/texfolia_core/tests/config_fixtures.rs), whose results sit beside
// them as .json. The schema should agree with the parser on every one, except
// the rust-only group: mistakes JSON Schema can't express.

const ajv = new Ajv({ allErrors: true });
ajv.addVocabulary(["x-taplo", "x-taplo-info"]);
const validate = ajv.compile(schema);

const fixtureDir = new URL("../test/config/", import.meta.url);
function fixtures(group: "valid" | "invalid" | "rust-only") {
  const dir = new URL(`${group}/`, fixtureDir);
  return readdirSync(dir)
    .filter((name) => name.endsWith(".toml"))
    .sort()
    .map((name) => ({
      name: `${group}/${name}`,
      text: readFileSync(new URL(name, dir), "utf8"),
      parsed: JSON.parse(
        readFileSync(new URL(name.replace(/\.toml$/, ".json"), dir), "utf8"),
      ) as ParseConfigResult,
    }));
}

/** Whether the schema accepts a file, as an editor reading it would. */
function schemaAccepts(text: string) {
  let data: unknown;
  try {
    data = parse(text);
  } catch {
    return false;
  }
  return validate(data);
}

const errors = (result: ParseConfigResult) =>
  result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");

test.each(fixtures("valid"))("schema accepts $name", ({ text, parsed }) => {
  expect(errors(parsed)).toEqual([]);
  expect(schemaAccepts(text)).toBe(true);
  // What the parser reads from it is a valid file too.
  expect(validate(parsed.config)).toBe(true);
});

test.each(fixtures("invalid"))("schema rejects $name", ({ text, parsed }) => {
  expect(errors(parsed).length).toBeGreaterThan(0);
  expect(schemaAccepts(text)).toBe(false);
});

test.each(fixtures("rust-only"))(
  "only the parser rejects $name",
  ({ text, parsed }) => {
    expect(errors(parsed).length).toBeGreaterThan(0);
    expect(schemaAccepts(text)).toBe(true);
  },
);

type SchemaNode = {
  description?: string;
  properties?: Record<string, SchemaNode>;
};

/** Every key the schema names, as `table.key`, except rule codes. */
function schemaKeys(node: SchemaNode = schema, prefix = ""): string[] {
  return Object.entries(node.properties ?? {}).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return path === "lint.rules" || !child.properties
      ? [path]
      : [path, ...schemaKeys(child, path)];
  });
}

test("every key has a description for hover help", () => {
  const lookup = (path: string) =>
    path
      .split(".")
      .reduce<SchemaNode>((node, key) => node.properties![key]!, schema);
  for (const path of schemaKeys())
    expect({ path, description: lookup(path).description }).toEqual({
      path,
      description: expect.any(String),
    });
});

test("the every-key fixture sets every key, so the parser knows them all", () => {
  const everyKey = fixtures("valid").find(
    ({ name }) => name === "valid/every-key.toml",
  );
  const set = (value: unknown, prefix = ""): string[] =>
    Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      return path === "lint.rules" ||
        typeof item !== "object" ||
        Array.isArray(item)
        ? [path]
        : [path, ...set(item, path)];
    });
  expect(set(everyKey!.parsed.config).sort()).toEqual(schemaKeys().sort());
});

test("[fmt] has every tex-fmt formatting key, under tex-fmt's names", () => {
  const upstream = Object.values(texFmtConfigKeys)
    .filter((key) => key !== "verbosity")
    .sort();
  expect(Object.keys(schema.properties.fmt.properties).sort()).toEqual(
    upstream,
  );
});

// Taplo, behind Even Better TOML in VS Code, reads the schema with Rust's
// regex flavor, so check it agrees as well as Ajv.
test("Taplo agrees with the parser on every fixture", async () => {
  const cli = new URL(
    "dist/cli.js",
    `file://${Bun.resolveSync("@taplo/cli/package.json", import.meta.dir)}`,
  ).pathname;
  const schemaUrl = new URL("../schemas/texfolia.schema.json", import.meta.url);
  const rejected = async (group: string) => {
    const dir = new URL(`${group}/`, fixtureDir).pathname;
    const files = readdirSync(dir)
      .filter((name) => name.endsWith(".toml"))
      .map((name) => dir + name);
    const run = Bun.spawn(
      [
        process.execPath,
        "--bun",
        cli,
        "check",
        "--no-auto-config",
        "--colors=never",
        `--schema=${schemaUrl.href}`,
        ...files,
      ],
      {
        stdout: "pipe",
        stderr: "pipe",
        env: { ...process.env, NO_COLOR: "1" },
      },
    );
    const output =
      (await new Response(run.stdout).text()) +
      (await new Response(run.stderr).text());
    await run.exited;
    expect(output).not.toContain("failed to load schema");
    return new Set(
      [...output.matchAll(/invalid file .*?path="([^"]+)"/g)].map((match) =>
        match[1]!.slice(dir.length),
      ),
    );
  };
  const names = (group: string) =>
    fixtures(group as "valid").map(({ name }) => name.slice(group.length + 1));
  expect(await rejected("valid")).toEqual(new Set());
  expect(await rejected("rust-only")).toEqual(new Set());
  expect(await rejected("invalid")).toEqual(new Set(names("invalid")));
}, 30_000);
