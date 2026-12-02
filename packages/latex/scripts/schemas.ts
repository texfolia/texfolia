// Writes the JSON Schemas of texfolia.toml and of a diagnostic.
// `bun run schemas` regenerates them; a test checks they are current.
import { jsonSchemas } from "../src/json-schema";

for (const [name, schema] of Object.entries(jsonSchemas))
  await Bun.write(
    new URL(`../schemas/${name}.schema.json`, import.meta.url),
    `${JSON.stringify(schema, null, 2)}\n`,
  );
