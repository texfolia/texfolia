// Publishes every workspace package that isn't `"private": true` to npm:
// builds them, packs them as npm will publish them, installs the tarballs in a
// throwaway project and runs them with Node, then runs `changeset publish`.
// The release workflow runs this through changesets/action; see
// .github/workflows/release.yml.
//
//   bun scripts/release.mjs version    apply changesets and sync the native CLI
//   bun scripts/release.mjs publish    build, check, and publish
//   bun scripts/release.mjs --check    build and check only; publishes nothing
//
// Changesets publishes with npm, which doesn't understand Bun's `workspace:`
// versions. Published packages depend on each other by exact version instead,
// which `changeset version` updates.

import { execFileSync } from "node:child_process";
import {
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dirname, "..");
const [mode] = process.argv.slice(2);
if (
  process.argv.length !== 3 ||
  !["version", "publish", "--check"].includes(mode)
)
  throw new Error("Usage: bun scripts/release.mjs version|publish|--check");

if (mode === "version") {
  run("bun", ["changeset", "version"]);
  // The npm launcher, its platform packages and Cargo's binary share a version.
  const path = join(root, "packages/cli/package.json");
  const cli = await Bun.file(path).json();
  for (const name of Object.keys(cli.optionalDependencies))
    if (name.startsWith("@texfolia/cli-"))
      cli.optionalDependencies[name] = cli.version;
  writeFileSync(path, JSON.stringify(cli, null, 2) + "\n");

  const cargo = join(root, "Cargo.toml");
  const manifest = readFileSync(cargo, "utf8").replace(
    /^version = "[^"]+"$/m,
    `version = "${cli.version}"`,
  );
  if (Bun.TOML.parse(manifest).workspace.package.version !== cli.version)
    throw new Error("Could not set the Cargo workspace version");
  writeFileSync(cargo, manifest);
  run("cargo", ["update", "--workspace"]);
  run("bun", ["install", "--lockfile-only"]);
  process.exit(0);
}

const { workspaces } = await Bun.file(join(root, "package.json")).json();
const published = globSync(
  workspaces.map((dir) => `${dir}/package.json`),
  { cwd: root },
)
  .map((path) => {
    const manifest = JSON.parse(readFileSync(join(root, path), "utf8"));
    return { dir: join(root, dirname(path)), manifest };
  })
  .filter((w) => !w.manifest.private);

function run(command, args, options = {}) {
  console.log(`$ ${command} ${args.join(" ")}`);
  return execFileSync(command, args, {
    cwd: root,
    stdio: "inherit",
    ...options,
  });
}

/** The JavaScript entry points a package exports, as import specifiers. */
function entryPoints(manifest) {
  const exports =
    manifest.exports ?? (manifest.main ? { ".": manifest.main } : {});
  return Object.entries(exports)
    .filter(([, target]) => {
      const file = typeof target === "string" ? target : target.import;
      return typeof file === "string" && /\.[cm]?js$/.test(file);
    })
    .map(([subpath]) => manifest.name + subpath.slice(1));
}

const smokeScript = (packages) => `
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

for (const specifier of ${JSON.stringify(packages.flatMap(entryPoints))}) {
  const module = await import(specifier);
  assert.ok(Object.keys(module).length > 0, specifier + " exports nothing");
  console.log("imported", specifier);
}

const bins = ${JSON.stringify(
  packages.flatMap(({ name, version, bin }) =>
    Object.keys(typeof bin === "string" ? { [name]: bin } : (bin ?? {})).map(
      (command) => ({ command, version }),
    ),
  ),
)};
for (const { command, version } of bins) {
  const bin = "node_modules/.bin/" + command;
  assert.equal(execFileSync(bin, ["--version"], { encoding: "utf8" }).trim(), version);
  console.log(command, "--version", version);
}

if (bins.some(({ command }) => command === "texfolia")) {
  const run = (args, input) =>
    execFileSync("node_modules/.bin/texfolia", args, { input, encoding: "utf8" });
  const formatted = run(["fmt", "--stdin"], "\\\\begin{itemize}\\n\\\\item One\\n\\\\end{itemize}\\n");
  assert.equal(formatted, "\\\\begin{itemize}\\n  \\\\item One\\n\\\\end{itemize}\\n");
  console.log("texfolia fmt --stdin formats");
  const problems = JSON.parse(
    run(["lint", "--stdin", "--format", "json"], "Wait...\\n"),
  );
  assert.ok(problems.some(({ code }) => code === "ellipsis"), "lint finds ellipsis");
  console.log("texfolia lint --stdin finds problems");
}
`;

const scratch = mkdtempSync(join(tmpdir(), "texfolia-release-"));
try {
  run("bun", [
    "run",
    "build",
    "--filter=texfolia_cli",
    ...published.map((w) => `--filter=${w.manifest.name}`),
  ]);

  const tarballs = published.map((w) => {
    const packed = JSON.parse(
      execFileSync(
        "npm",
        ["pack", w.dir, "--pack-destination", scratch, "--json"],
        { cwd: root, encoding: "utf8" },
      ),
    );
    const [{ filename, files }] = Object.values(packed);
    const paths = new Set(files.map((file) => file.path));
    for (const required of ["package.json", "README.md", "LICENSE"])
      if (!paths.has(required))
        throw new Error(`${filename} is missing ${required}`);
    console.log(`packed ${filename} (${files.length} files)`);
    return join(scratch, filename);
  });

  const project = join(scratch, "smoke");
  mkdirSync(project);
  writeFileSync(
    join(project, "package.json"),
    JSON.stringify({ name: "smoke", private: true, type: "module" }),
  );
  writeFileSync(
    join(project, "smoke.mjs"),
    smokeScript(published.map((w) => w.manifest)),
  );
  // npm installs the peer dependencies (CodeMirror, Lezer) from the registry.
  run("npm", ["install", "--no-audit", "--no-fund", ...tarballs], {
    cwd: project,
  });
  run("node", ["smoke.mjs"], {
    cwd: project,
    env: {
      ...process.env,
      TEXFOLIA_BINARY:
        process.env.TEXFOLIA_BINARY ?? join(root, "target/debug/texfolia"),
    },
  });

  if (mode === "publish") run("bun", ["changeset", "publish"]);
  else {
    console.log(
      `\nChecked ${published.map((w) => `${w.manifest.name}@${w.manifest.version}`).join(", ")}. Nothing was published.`,
    );
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
