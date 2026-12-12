// Plans a CI run: which jobs start, which tests they run, and how the tests
// split into shards of similar recorded duration. Runs under Bun.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Repository } from "./ci-graph.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const web = "apps/web/";
const test = `${web}test/`;
const docsApp = "apps/docs/";

// Integration suites. Each loads the whole app, so any runtime web change
// selects all of them; a change confined to a suite's inputs selects only that
// suite. `run` commands start from the repository root. Suites in the engine
// job need the compiler image; the rest are packed into shards that start
// Postgres (`db`), build the production app (`build`) or install Chromium
// (`browser`) when one of their suites needs it.
export const suites = {
  settings: {
    inputs: ["settings.ts"],
    db: true,
    run: ["bun run --cwd apps/web test:settings"],
  },
  pricing: {
    inputs: ["pricing.ts"],
    db: true,
    build: true,
    browser: true,
    run: ["bun run --cwd apps/web test:pricing:prebuilt"],
  },
  "sign-in": {
    inputs: ["sign-in.ts"],
    db: true,
    browser: true,
    run: ["bun run --cwd apps/web test:sign-in"],
  },
  login: {
    inputs: ["login.ts"],
    browser: true,
    run: ["bun run --cwd apps/web test:login"],
  },
  "editor-keymaps": {
    inputs: ["editor-keymaps.ts", "editor-keymaps/"],
    browser: true,
    run: ["bun run --cwd apps/web test:editor-keymaps"],
  },
  spelling: {
    inputs: ["spelling.ts", "spelling/"],
    browser: true,
    run: ["bun run --cwd apps/web test:spelling"],
  },
  synctex: {
    inputs: ["synctex.ts", "fixtures/synctex/", "editor-runtime/"],
    browser: true,
    run: ["bun run --cwd apps/web test:synctex"],
  },
  themes: {
    inputs: ["theme-preview.ts", "editor-runtime/"],
    browser: true,
    run: ["bun run --cwd apps/web test:themes"],
  },
  "editor-runtime": {
    inputs: ["editor-runtime.ts", "editor-runtime/", "pdf-fixture.ts"],
    browser: true,
    run: ["bun run --cwd apps/web test:editor-runtime"],
  },
  "editor-features": {
    inputs: ["editor-features.ts", "editor-runtime/", "pdf-fixture.ts"],
    browser: true,
    run: ["bun run --cwd apps/web test:editor-features"],
  },
  "workspace-accessibility": {
    inputs: ["workspace-accessibility.ts", "editor-runtime/", "pdf-fixture.ts"],
    browser: true,
    run: ["bun run --cwd apps/web test:workspace-accessibility"],
  },
  "visual-editor": {
    inputs: ["visual-editor.ts", "editor-runtime/", "pdf-fixture.ts"],
    browser: true,
    run: ["bun run --cwd apps/web test:visual-editor"],
  },
  "compile-engine": {
    job: "engine",
    inputs: ["compile-engine.ts"],
    run: ["bun run --cwd apps/web test:compile-engine"],
  },
  "workspace-upload": {
    job: "engine",
    inputs: ["workspace-upload.ts", "editor-runtime/"],
    browser: true,
    run: ["bun run --cwd apps/web test:workspace-upload"],
  },
  database: {
    inputs: ["postgres.ts", "postgres/"],
    db: true,
    run: ["bun run apps/web/test/postgres.ts"],
  },
  "compile-route": {
    inputs: ["compile-route.ts", "compile-route/"],
    db: true,
    run: ["bun run --cwd apps/web test:compile-route"],
  },
  mcp: {
    inputs: ["mcp.ts", "mcp/"],
    db: true,
    run: ["bun run --cwd apps/web test:mcp"],
  },
  "ai-billing": {
    inputs: ["ai-billing.ts", "prepaid-billing.ts"],
    db: true,
    run: [
      "bun run --cwd apps/web test:ai-billing",
      "bun run --cwd apps/web test:prepaid-billing",
    ],
  },
  assistant: {
    inputs: ["ai-assistant.ts"],
    db: true,
    build: true,
    browser: true,
    run: ["bun run --cwd apps/web test:ai-assistant"],
  },
  collaboration: {
    inputs: [
      "collaboration.ts",
      "collaboration/",
      "collaboration-cache.ts",
      "collaboration-cache/",
    ],
    db: true,
    browser: true,
    run: [
      "bun run --cwd apps/web test:collaboration",
      "bun run --cwd apps/web test:collaboration-cache",
    ],
  },
  "organization-templates": {
    inputs: ["organization-templates.ts"],
    db: true,
    build: true,
    browser: true,
    run: ["bun run --cwd apps/web test:organization-templates"],
  },
  "workspace-metadata": {
    inputs: ["workspace-metadata.ts"],
    db: true,
    build: true,
    browser: true,
    run: ["bun run --cwd apps/web test:workspace-metadata:prebuilt"],
  },
  "ui-overhaul": {
    inputs: ["ui-overhaul.ts", "pdf-fixture.ts"],
    db: true,
    build: true,
    browser: true,
    run: ["bun run --cwd apps/web test/ui-overhaul.ts"],
  },
  git: {
    inputs: ["git-integration.ts", "git/"],
    db: true,
    run: ["bun run --cwd apps/web test:git"],
  },
  "source-storage": {
    inputs: [
      "source-storage.ts",
      "source-storage/",
      "save-source.ts",
      "worker-integration.ts",
    ],
    db: true,
    run: ["bun run apps/web/test/source-storage.ts"],
  },
  projects: {
    inputs: [
      "projects.ts",
      "projects/",
      "save-source.ts",
      "worker-integration.ts",
    ],
    db: true,
    run: ["bun run --cwd apps/web test:projects"],
  },
  "production-assets": {
    inputs: ["production-assets.ts", "login.ts", "pdf-fixture.ts"],
    build: true,
    browser: true,
    run: ["bun run --cwd apps/web test:production-assets"],
  },
};

// A shard pays about a minute of setup, so it should hold at least that much
// testing. Unit shards run their files in parallel on four cores.
export const shardTargets = {
  unit: { ms: 60_000, max: 4, unknown: 1_000 },
  suites: { ms: 45_000, max: 8, unknown: 30_000 },
};

// What a shard spends once before its first suite that needs it.
const shardSetup = { db: 5_000, build: 15_000, browser: 15_000 };

function matches(path, input) {
  return input.endsWith("/") ? path.startsWith(input) : path === input;
}

// Rust sources and Cargo files. The Rust workflow (latex-core.yml) checks them,
// and Bun code loads the checked-in WASM build, so they reach nothing here.
function rust(path) {
  return (
    path.startsWith("crates/") ||
    ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml"].includes(path)
  );
}

function documentation(path) {
  return (
    /(^|\/)README\.md$/.test(path) ||
    ["docs/", ".agents/", ".zed/"].some((input) => path.startsWith(input)) ||
    path === "LICENSE"
  );
}

function requiresFullRun(path) {
  if (
    path.startsWith(".github/") ||
    path.startsWith("scripts/") ||
    path.startsWith("packages/tsconfig/") ||
    /(^|\/)(\.env[^/]*|\.dev\.vars[^/]*|[^/]*schema[^/]*|(?:[^/]*[-.])?env(?:[-.][^/]*)?|environment(?:\.[^/]*)?|wrangler\.[^/]+|worker-configuration\.d\.ts)(\/|$)/.test(
      path,
    )
  )
    return true;
  if (
    documentation(path) ||
    rust(path) ||
    path.startsWith("fixtures/compiler/")
  )
    return false;
  return !path.startsWith("apps/") && !path.startsWith("packages/");
}

// Paths in a package that can't change what the package does at runtime.
function packageTooling(path) {
  return (
    /^packages\/[^/]+\/(test|tests|bench|scripts)\//.test(path) ||
    /[._](test|spec)\.[cm]?[jt]sx?$/.test(path)
  );
}

/**
 * Splits weighted items into at most `max` shards of about `ms` each. Each
 * item goes, longest first, to the shard where it finishes soonest, counting
 * the setup (`setup(item)`: names with a cost in ms) a shard pays once.
 */
export function pack(items, weight, { ms, max, unknown }, setup = () => ({})) {
  if (!items.length) return [];
  const known = items.map(weight).filter((value) => value !== undefined);
  const fallback = known.length
    ? known.sort((a, b) => a - b)[Math.floor(known.length / 2)]
    : unknown;
  const weighted = items.map((item) => ({
    item,
    ms: weight(item) ?? fallback,
  }));
  const total = weighted.reduce((sum, { ms: value }) => sum + value, 0);
  const count = Math.max(1, Math.min(max, items.length, Math.ceil(total / ms)));
  const shards = Array.from({ length: count }, () => ({
    items: [],
    ms: 0,
    setup: new Set(),
  }));
  const extra = (shard, item) =>
    Object.entries(setup(item)).reduce(
      (sum, [name, cost]) => sum + (shard.setup.has(name) ? 0 : cost),
      0,
    );
  for (const entry of weighted.sort(
    (a, b) => b.ms - a.ms || String(a.item).localeCompare(String(b.item)),
  )) {
    // Ties go to the shard that already paid for the setup.
    const finish = (shard) => shard.ms + extra(shard, entry.item);
    let best = shards[0];
    for (const shard of shards)
      if (
        finish(shard) < finish(best) ||
        (finish(shard) === finish(best) &&
          extra(shard, entry.item) < extra(best, entry.item))
      )
        best = shard;
    best.ms += entry.ms + extra(best, entry.item);
    for (const name of Object.keys(setup(entry.item))) best.setup.add(name);
    best.items.push(entry.item);
  }
  return shards
    .filter((shard) => shard.items.length)
    .map(({ items: shardItems, ms: shardMs }) => ({
      items: shardItems.sort(),
      ms: shardMs,
    }));
}

export function readTimings(path) {
  for (const candidate of [path, `${root}scripts/ci-timings.json`])
    if (candidate && existsSync(candidate)) {
      const timings = JSON.parse(readFileSync(candidate, "utf8"));
      return { files: timings.files ?? {}, suites: timings.suites ?? {} };
    }
  return { files: {}, suites: {} };
}

export function selectChecks(
  paths,
  { fallback = false, repository, timings = { files: {}, suites: {} } } = {},
) {
  const repo = repository ?? new Repository(root);
  const full = fallback || paths.some(requiresFullRun);
  const code = paths.filter((path) => !documentation(path) && !rust(path));
  const compiler =
    full ||
    code.some(
      (path) =>
        path.startsWith("apps/compiler/") ||
        path.startsWith("fixtures/compiler/"),
    );
  const webDependencies = new Set();
  const webWorkspace = repo.byName.get("web");
  if (webWorkspace) {
    // Everything web depends on, directly or transitively.
    const queue = [...webWorkspace.dependencies];
    while (queue.length) {
      const name = queue.pop();
      const workspace = repo.byName.get(name);
      if (!workspace || webDependencies.has(name)) continue;
      webDependencies.add(name);
      queue.push(...workspace.dependencies);
    }
  }
  const runtime = code.some((path) => {
    if (path.startsWith("fixtures/compiler/")) return true;
    if (path.startsWith(web))
      return (
        !path.startsWith(test) && !/[._](test|spec)\.[cm]?[jt]sx?$/.test(path)
      );
    const workspace = repo.workspaceOf(path);
    return Boolean(
      workspace && webDependencies.has(workspace.name) && !packageTooling(path),
    );
  });
  const changed = (inputs) =>
    code.some((path) => inputs.some((input) => matches(path, test + input)));
  const unknownTest = code.some(
    (path) =>
      path.startsWith(test) &&
      !/[._](test|spec)\.[cm]?[jt]sx?$/.test(path) &&
      !Object.values(suites)
        .flatMap((suite) => suite.inputs)
        .some((input) => matches(path, test + input)),
  );
  const selected = Object.fromEntries(
    Object.entries(suites).map(([name, suite]) => [
      name,
      full ||
        runtime ||
        unknownTest ||
        // The engine's image holds everything in the compiler.
        (compiler && suite.job === "engine") ||
        changed(suite.inputs),
    ]),
  );

  // Unit tests never read the docs pages.
  const unitFiles = full
    ? repo.allTests()
    : repo.testsReaching(code.filter((path) => !path.startsWith(docsApp)));
  const unit = pack(
    unitFiles,
    (file) => timings.files[file],
    shardTargets.unit,
  ).map((shard, index, all) => ({
    name: `${index + 1}/${all.length}`,
    files: shard.items.join(" "),
    estimate: Math.round(shard.ms / 1000),
  }));
  if (compiler) unit.push({ name: "Go", go: true, files: "", estimate: 0 });

  const sharded = Object.keys(suites).filter(
    (name) => selected[name] && !suites[name].job,
  );
  const setupCost = (name) =>
    Object.fromEntries(
      Object.entries(shardSetup).filter(([key]) => suites[name][key]),
    );
  const suiteShards = pack(
    sharded,
    (name) => timings.suites[name],
    shardTargets.suites,
    setupCost,
  ).map((shard, index, all) => {
    const needs = (key) =>
      shard.items.some((name) => Boolean(suites[name][key]));
    return {
      name: `${index + 1}/${all.length}`,
      suites: shard.items.join(" "),
      db: needs("db"),
      build: needs("build"),
      browser: needs("browser"),
      estimate: Math.round(shard.ms / 1000),
    };
  });
  const engineSuites = Object.keys(suites).filter(
    (name) => selected[name] && suites[name].job === "engine",
  );
  const docs = full || code.some((path) => path.startsWith(docsApp));
  const workspaces = code.some(
    (path) =>
      path.startsWith(web) ||
      path.startsWith("apps/vscode/") ||
      path.startsWith("packages/"),
  );

  return {
    full,
    compiler,
    docs,
    zed:
      full ||
      code.some((path) => path.startsWith("apps/zed/")) ||
      paths.includes("rust-toolchain.toml"),
    typecheck: docs || workspaces,
    build: docs || workspaces,
    unit,
    "has-unit": unit.length > 0,
    "suite-shards": suiteShards,
    "has-suites": suiteShards.length > 0,
    engine: compiler || engineSuites.length > 0,
    "engine-suites": engineSuites.join(" "),
    "engine-browser": engineSuites.some((name) => suites[name].browser),
    ...selected,
  };
}

export function changedPaths(base, head = "HEAD", cwd = process.cwd()) {
  // Include both sides of renames so moving a suite input cannot skip its owner.
  return execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", "-z", `${base}...${head}`],
    {
      cwd,
      encoding: "utf8",
    },
  )
    .split("\0")
    .filter(Boolean);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const base = process.env.CI_BASE_SHA;
  const timings = readTimings(process.env.CI_TIMINGS);
  const repository = new Repository(process.cwd());
  let plan;
  try {
    // Pushes to main check the merged result in full, not only the pushed diff.
    if (process.env.CI_FULL_RUN === "true")
      throw new Error("Full run requested for a push to main");
    if (!base || !/^[a-f0-9]{40}$/.test(base))
      throw new Error("Missing PR base SHA");
    plan = selectChecks(changedPaths(base), { repository, timings });
  } catch (error) {
    console.warn(`Running all checks: ${error.message}`);
    plan = selectChecks([], { fallback: true, repository, timings });
  }
  console.info(JSON.stringify(plan, null, 2));
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `plan=${JSON.stringify(plan)}\n`);
}
