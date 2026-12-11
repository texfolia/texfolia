// Bundles starters/*/ into src/starters.json (with files, for the server and
// the CLI) and src/catalog.ts (without files, for the browser), so the web
// Worker can use them without a file system.
import { join } from "node:path";

import { readStarters, renderCatalog, renderStartersJson } from "./starters";

const src = join(import.meta.dir, "../../src/lib/templates");
const starters = await readStarters();
await Bun.write(join(src, "starters.json"), renderStartersJson(starters));
await Bun.write(join(src, "catalog.ts"), renderCatalog(starters));
console.log(`Generated ${starters.length} starters.`);
