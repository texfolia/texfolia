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
// versions, so while this runs each published package.json names the exact
// versions of its workspace dependencies. The files are restored afterwards.

import { execFileSync } from "node:child_process";
import {
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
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
    const text = readFileSync(join(root, path), "utf8");
    return { dir: join(root, dirname(path)), text, manifest: JSON.parse(text) };
  })
  .filter((w) => !w.manifest.private);
const byName = new Map(published.map((w) => [w.manifest.name, w.manifest]));

// Publishing before `changeset version` would publish the old versions, as
// happened with 0.0.0 on the first release. In prerelease mode, changesets
// already versioned stay in the folder and are listed in pre.json.
const changesetDir = join(root, ".changeset");
const prePath = join(changesetDir, "pre.json");
const preState = existsSync(prePath)
  ? JSON.parse(readFileSync(prePath, "utf8"))
  : undefined;
const versioned = new Set(preState?.mode === "pre" ? preState.changesets : []);
const pending = readdirSync(changesetDir)
  .filter((file) => file.endsWith(".md") && file !== "README.md")
  .map((file) => file.slice(0, -".md".length))
  .filter((id) => !versioned.has(id));
if (pending.length && mode === "publish") {
  console.error(
    `Not publishing: ${pending.length} changeset(s) haven't been versioned yet (${pending.join(", ")}). Merge the version pull request, pull, and run this again.`,
  );
  process.exit(1);
}

function run(command, args, options = {}) {
  console.log(`$ ${command} ${args.join(" ")}`);
  return execFileSync(command, args, {
    cwd: root,
    stdio: "inherit",
    ...options,
  });
}

/** The manifest npm should see: workspace versions pinned, no dev dependencies or source condition. */
function publishedManifest(manifest) {
  const result = structuredClone(manifest);
  delete result.devDependencies;
  // The source condition lets the monorepo skip builds; src isn't published.
  for (const target of Object.values(result.exports ?? {}))
    if (target && typeof target === "object") delete target["@texfolia/source"];
  for (const field of [
    "dependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    for (const [name, spec] of Object.entries(result[field] ?? {})) {
      if (!spec.startsWith("workspace:")) continue;
      const target = byName.get(name);
      if (!target)
        throw new Error(
          `${manifest.name} depends on ${name}, which isn't published`,
        );
      // Like `bun publish`: workspace:* is the exact version, workspace:^ a
      // caret range, and any other range is kept.
      const range = spec.slice("workspace:".length);
      result[field][name] =
        range === "*"
          ? target.version
          : range === "^" || range === "~"
            ? `${range}${target.version}`
            : range;
    }
  }
  return result;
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

  for (const w of published)
    writeFileSync(
      join(w.dir, "package.json"),
      `${JSON.stringify(publishedManifest(w.manifest), null, 2)}\n`,
    );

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
    if (
      readFileSync(join(w.dir, "package.json"), "utf8").includes('"workspace:')
    )
      throw new Error(`${filename} still has a workspace: version`);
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
  for (const w of published) writeFileSync(join(w.dir, "package.json"), w.text);
  rmSync(scratch, { recursive: true, force: true });
}
