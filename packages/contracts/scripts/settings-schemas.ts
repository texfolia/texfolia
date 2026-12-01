// Writes the JSON Schemas for settings.json and keybindings.json.
// `bun run schemas` regenerates them; a test checks they are current.
import { settingsJsonSchemas } from "../src/settings-json-schema";

for (const [name, schema] of Object.entries(settingsJsonSchemas))
  await Bun.write(
    new URL(`../schemas/${name}.schema.json`, import.meta.url),
    `${JSON.stringify(schema, null, 2)}\n`,
  );
