// Writes a copy of turbo.json without Cargo discovery and prints its path.
//
// With experimentalCargoWorkspaces on, Turbo runs `cargo metadata` for
// --affected and for filters such as `web^...`, even when every Rust package
// is filtered out. On a CI runner that installs the pinned Rust toolchain and
// downloads every crate. CI jobs that run no Rust task point
// TURBO_ROOT_TURBO_JSON at this file instead (see .github/actions/setup-ci).
// Task hashes stay the same. Runs under Bun, whose JSONC parser reads the
// comments turbo.json allows.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const config = Bun.JSONC.parse(readFileSync(join(root, "turbo.json"), "utf8"));
delete config.futureFlags.experimentalCargoWorkspaces;
const out = join(root, ".turbo/without-cargo.json");
mkdirSync(join(root, ".turbo"), { recursive: true });
writeFileSync(out, `${JSON.stringify(config, null, 2)}\n`);
console.log(out);
