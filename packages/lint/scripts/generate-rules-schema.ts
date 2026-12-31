// Writes every lint rule into texfolia.schema.json's `[lint.rules]`, so
// editors complete rule codes and show what each rule checks.
// `bun run generate:rules-schema` rewrites it; a test checks it is current.
import { ruleSchemaProperties } from "../src/schema-rules";

const url = new URL(
  "../../latex/schemas/texfolia.schema.json",
  import.meta.url,
);
const schema = await Bun.file(url).json();
schema.properties.lint.properties.rules.properties = ruleSchemaProperties();
await Bun.write(url, `${JSON.stringify(schema, null, 2)}\n`);
