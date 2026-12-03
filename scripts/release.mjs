// Publishes every workspace package that isn't `"private": true` to npm:
// builds them, packs them as npm will publish them, installs the tarballs in a
// throwaway project and runs them with Node, then runs `changeset publish`.
// The release workflow runs this through changesets/action; see
// docs/development/releasing-packages.md.
//
//   bun run release          build, check, and publish
//   bun run release:check    build and check only; publishes nothing
//
// Changesets publishes with npm, which doesn't understand Bun's `workspace:`
// versions, so while this runs each published package.json names the exact
// versions of its workspace dependencies. The files are restored afterwards.

import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const checkOnly = process.argv.includes("--check");

const workspaces = ["apps", "packages"]
  .flatMap((folder) =>
    readdirSync(join(root, folder)).map((name) => join(root, folder, name)),
  )
  .filter((dir) => existsSync(join(dir, "package.json")))
  .map((dir) => {
    const text = readFileSync(join(dir, "package.json"), "utf8");
    return { dir, text, manifest: JSON.parse(text) };
  });
const byName = new Map(workspaces.map((w) => [w.manifest.name, w.manifest]));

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
if (pending.length && !checkOnly) {
  console.error(
    `Not publishing: ${pending.length} changeset(s) haven't been versioned yet (${pending.join(", ")}). Merge the version pull request, pull, and run this again.`,
  );
  process.exit(1);
}
const published = workspaces.filter((w) => !w.manifest.private);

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
      if (!target || target.private)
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
    "x",
    "turbo",
    "run",
    "build",
    ...published.map((w) => `--filter=${w.manifest.name}`),
  ]);

  for (const w of published)
    writeFileSync(
      join(w.dir, "package.json"),
      `${JSON.stringify(publishedManifest(w.manifest), null, 2)}\n`,
    );

  const tarballs = published.map((w) => {
    const [{ filename, files }] = JSON.parse(
      execFileSync(
        "npm",
        ["pack", w.dir, "--pack-destination", scratch, "--json"],
        { cwd: root, encoding: "utf8" },
      ),
    );
    const paths = new Set(files.map((file) => file.path));
    for (const required of ["package.json", "README.md", "LICENSE"])
      if (!paths.has(required))
        throw new Error(`${filename} is missing ${required}`);
    const packed = readFileSync(join(w.dir, "package.json"), "utf8");
    if (packed.includes('"workspace:'))
      throw new Error(`${filename} still has a workspace: version`);
    console.log(`packed ${filename} (${files.length} files)`);
    return join(scratch, filename);
  });

  const project = join(scratch, "smoke");
  run("mkdir", ["-p", project]);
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
  const localBinary = [
    join(root, "target/release/texfolia"),
    join(root, "target/debug/texfolia"),
  ].find((candidate) => existsSync(candidate));
  run("node", ["smoke.mjs"], {
    cwd: project,
    env: {
      ...process.env,
      ...(localBinary && !process.env.TEXFOLIA_BINARY
        ? { TEXFOLIA_BINARY: localBinary }
        : {}),
    },
  });

  if (checkOnly) {
    console.log(
      `\nChecked ${published.map((w) => `${w.manifest.name}@${w.manifest.version}`).join(", ")}. Nothing was published.`,
    );
  } else {
    const result = spawnSync("bun", ["x", "changeset", "publish"], {
      cwd: root,
      stdio: "inherit",
    });
    process.exitCode = result.status ?? 1;
  }
} finally {
  for (const w of published) writeFileSync(join(w.dir, "package.json"), w.text);
  rmSync(scratch, { recursive: true, force: true });
}
