// Writes the JSON Schema of a diagnostic.
// `bun run generate:diagnostic-schema` regenerates it; a test checks it is current.
import { jsonSchemas } from "../src/json-schema";

for (const [name, schema] of Object.entries(jsonSchemas))
  await Bun.write(
    new URL(`../schemas/${name}.schema.json`, import.meta.url),
    `${JSON.stringify(schema, null, 2)}\n`,
  );
