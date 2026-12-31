import { expect, test } from "bun:test";

import { jsonSchemas } from "./json-schema.js";

test("the generated JSON Schema files are current (run `bun run generate:diagnostic-schema`)", async () => {
  for (const [name, schema] of Object.entries(jsonSchemas))
    expect(
      await Bun.file(
        new URL(`../schemas/${name}.schema.json`, import.meta.url),
      ).json(),
    ).toEqual(JSON.parse(JSON.stringify(schema)));
});
