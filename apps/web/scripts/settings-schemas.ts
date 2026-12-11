// Writes the JSON Schemas for settings.json and keybindings.json.
// `bun run settings:schemas` regenerates them; a test checks they are current.
import { settingsJsonSchemas } from "../src/lib/settings/settings-json-schema";

for (const [name, schema] of Object.entries(settingsJsonSchemas))
  await Bun.write(
    new URL(`../src/lib/settings/schemas/${name}.schema.json`, import.meta.url),
    `${JSON.stringify(schema, null, 2)}\n`,
  );
