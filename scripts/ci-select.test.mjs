import { test } from "bun:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Repository } from "./ci-graph.mjs";
import {
  changedPaths,
  pack,
  readTimings,
  selectChecks,
  suites,
} from "./ci-select.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { cwd: root, encoding: "utf8" },
)
  .split("\0")
  .filter((path) => path && existsSync(join(root, path)));
const repository = new Repository(root, files);
const timings = readTimings();
const plan = (paths, options = {}) =>
  selectChecks(paths, { repository, timings, ...options });
const selectedSuites = (result) =>
  Object.keys(suites).filter((name) => result[name]);
const sharded = (result) =>
  result["suite-shards"].flatMap((shard) => shard.suites.split(" "));
const unitFiles = (result) =>
  result.unit.flatMap((shard) => shard.files.split(" ").filter(Boolean));
const workflow = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");

test("documentation runs only lint", () => {
  const result = plan([
    "docs/features/projects.md",
    "apps/web/src/lib/builds/README.md",
    "packages/latex/README.md",
  ]);
  for (const key of [
    "full",
    "compiler",
    "typecheck",
    "build",
    "has-unit",
    "has-suites",
    "engine",
  ])
    assert.equal(result[key], false, key);
});

test("Rust changes leave Bun and Go checks to the Rust workflow", () => {
  const result = plan([
    "crates/texfolia_core/src/lib.rs",
    "crates/texfolia_wasm/turbo.json",
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
  ]);
  for (const key of [
    "full",
    "compiler",
    "typecheck",
    "build",
    "has-unit",
    "has-suites",
    "engine",
  ])
    assert.equal(result[key], false, key);
});

test("docs pages select the standalone build and smoke test", () => {
  const result = plan(["apps/docs/content/docs/(guide)/projects.md"]);
  assert.deepEqual(selectedSuites(result), []);
  assert.equal(result.docs, true);
  assert.equal(result.typecheck, true);
  assert.equal(result.build, true);
  for (const key of ["full", "compiler", "has-unit", "engine"])
    assert.equal(result[key], false, key);
});

test("VS Code changes select workspace checks and the extension tests", () => {
  const result = plan(["apps/vscode/src/resolve.ts"]);
  assert.equal(result.typecheck, true);
  assert.equal(result.build, true);
  assert.ok(unitFiles(result).includes("apps/vscode/src/resolve.test.ts"));
  assert.equal(result.zed, false);
});

test("Web UI and root browser changes select the compiler-backed browser job", () => {
  for (const path of [
    "e2e/web.ts",
    "apps/web/src/App.tsx",
    "apps/web/src/components/project/workspace.module.css",
    "apps/web/src/components/project/project-dock.tsx",
    "apps/web/src/layouts/project-layout.tsx",
    "apps/web/src/components/workspace-showcase.tsx",
    "apps/web/src/components/ui/site-navigation.tsx",
    "apps/web/src/components/ui/select-field.tsx",
  ]) {
    const result = plan([path]);
    assert.equal(result["web-e2e"], true);
    assert.equal(result.engine, true);
    assert.equal(result["engine-browser"], true);
    assert.deepEqual(selectedSuites(result), []);
  }
  assert.equal(plan(["apps/web/src/App.tsx"]).typecheck, true);
  assert.equal(plan(["apps/web/src/lib/auth/auth.ts"])["web-e2e"], true);
});

test("Zed changes select the Zed build", () => {
  const result = plan(["apps/zed/src/lib.rs"]);
  assert.equal(result.zed, true);
  assert.equal(result.build, false);
  assert.equal(result.typecheck, false);
});

test("Go changes run Go tests and the engine without other suites", () => {
  const result = plan(["apps/compiler/compile.go"]);
  assert.deepEqual(selectedSuites(result), ["compile-engine"]);
  assert.equal(result.compiler, true);
  assert.equal(result.engine, true);
  assert.equal(result["engine-suites"], "compile-engine");
  assert.equal(result["has-suites"], false);
  assert.deepEqual(
    result.unit.map(({ name }) => name),
    ["Go"],
  );
});

test("the path-policy fixture reaches the compiler, the app, and its own tests", () => {
  const result = plan(["apps/compiler/testdata/path-policy.json"]);
  assert.equal(result.full, false);
  assert.equal(result.compiler, true);
  assert.deepEqual(selectedSuites(result), Object.keys(suites));
  assert.ok(
    unitFiles(result).includes("apps/web/src/lib/projects/path-policy.test.ts"),
  );
});

test("unit tests follow imports across workspace packages", () => {
  const files = unitFiles(plan(["packages/latex/src/diagnostics.ts"]));
  assert.ok(files.includes("packages/latex/src/diagnostics.test.ts"));
  assert.ok(
    files.includes("apps/web/src/lib/compile/diagnostics.test.ts"),
    "web test importing @texfolia/latex",
  );
  assert.ok(!files.includes("packages/synctex/test/read.test.ts"));
});

test("a package web doesn't use skips the app's suites", () => {
  const result = plan(["packages/cli/bin/texfolia.js"]);
  assert.equal(result["has-suites"], false);
  assert.equal(result.engine, false);
  assert.ok(
    unitFiles(result).every((file) => file.startsWith("packages/cli/")),
  );
});

test("package changes web depends on run every suite; package tests don't", () => {
  assert.deepEqual(
    selectedSuites(plan(["packages/latex/src/diagnostics.ts"])),
    Object.keys(suites),
  );
  const testOnly = plan(["packages/latex/src/diagnostics.test.ts"]);
  assert.deepEqual(selectedSuites(testOnly), []);
  assert.deepEqual(unitFiles(testOnly), [
    "packages/latex/src/diagnostics.test.ts",
  ]);
});

test("data files reach every test in their workspace, manifests reach dependents", () => {
  const fixture = unitFiles(
    plan(["packages/synctex/test/fixtures/forms/generated/lualatex.edit.tsv"]),
  );
  assert.ok(
    fixture.length > 0 &&
      fixture.every((file) => file.startsWith("packages/synctex/")),
  );
  const manifest = unitFiles(plan(["apps/web/package.json"]));
  assert.ok(manifest.some((file) => file.startsWith("apps/web/")));
});

test("web unit test changes skip integration suites", () => {
  const result = plan(["apps/web/src/lib/etag.test.ts"]);
  assert.deepEqual(unitFiles(result), ["apps/web/src/lib/etag.test.ts"]);
  assert.equal(result["has-suites"], false);
  assert.equal(result.engine, false);
});

test("every mapped test input selects its owners and their setup", () => {
  for (const suite of Object.values(suites))
    for (const input of suite.inputs) {
      const path = `apps/web/test/${input}${input.endsWith("/") ? "worker.ts" : ""}`;
      const result = plan([path]);
      const owners = Object.entries(suites).filter(([, candidate]) =>
        candidate.inputs.includes(input),
      );
      assert.deepEqual(
        selectedSuites(result),
        owners.map(([name]) => name),
        path,
      );
      const shardOwners = owners.filter(([, owner]) => !owner.job);
      assert.deepEqual(
        sharded(result).sort(),
        shardOwners.map(([name]) => name).sort(),
        path,
      );
      for (const setup of ["db", "build", "browser"])
        assert.equal(
          result["suite-shards"].some((shard) => shard[setup]),
          shardOwners.some(([, owner]) => Boolean(owner[setup])),
          `${path}: ${setup}`,
        );
    }
});

test("shards cover every suite outside the engine once", () => {
  const result = plan(["apps/web/src/lib/auth/auth.ts"]);
  assert.deepEqual(
    sharded(result).sort(),
    Object.keys(suites)
      .filter((name) => !suites[name].job)
      .sort(),
  );
  assert.ok(result["suite-shards"].length >= 1);
  assert.deepEqual(
    plan(["apps/web/test/git-integration.ts"])["suite-shards"].map(
      ({ suites: names }) => names,
    ),
    ["git"],
  );
});

test("suite commands name scripts and files that exist", () => {
  const { scripts } = JSON.parse(
    readFileSync(join(root, "apps/web/package.json"), "utf8"),
  );
  for (const [name, suite] of Object.entries(suites))
    for (const command of suite.run) {
      const script = /--cwd apps\/web (test:[\w:-]+)$/.exec(command)?.[1];
      const file =
        /bun run (?:--cwd apps\/web )?((?:apps\/web\/)?test\/[\w/-]+\.ts)$/.exec(
          command,
        )?.[1];
      assert.ok(script || file, `${name}: ${command}`);
      if (script) assert.ok(scripts[script], `${name}: ${script}`);
      if (file)
        assert.ok(
          repository.files.has(
            file.startsWith("apps/") ? file : `apps/web/${file}`,
          ),
          `${name}: ${file}`,
        );
    }
  assert.ok(workflow.includes("bun scripts/ci-suites.mjs"));
});

test("runtime web changes keep every integration suite", () => {
  for (const path of [
    "apps/web/src/lib/auth/auth.ts",
    "apps/web/public/logo.svg",
    "apps/web/vite.config.ts",
  ])
    assert.deepEqual(selectedSuites(plan([path])), Object.keys(suites), path);
});

test("lockfile, CI, environment, schema, and unknown root changes select everything", () => {
  const all = repository.allTests();
  for (const path of [
    "packages/tsconfig/base.json",
    "bun.lock",
    "package.json",
    "turbo.json",
    ".github/workflows/ci.yml",
    ".github/actions/setup-ci/action.yml",
    "scripts/ci-select.mjs",
    "bunfig.toml",
    "apps/web/.env.local",
    "apps/web/.dev.vars",
    "apps/web/src/env.ts",
    "apps/web/src/vite-env.d.ts",
    "apps/web/src/env/config.ts",
    "apps/web/src/lib/projects/project.schema.ts",
    "go.work",
    "apps/web/worker-configuration.d.ts",
    "new-build-config.json",
  ]) {
    const result = plan([path]);
    assert.equal(result.full, true, path);
    assert.equal(result.compiler, true, path);
    assert.deepEqual(selectedSuites(result), Object.keys(suites), path);
    assert.deepEqual(unitFiles(result).sort(), all, path);
  }
});

test("unmapped test helpers fall back to every suite", () => {
  assert.deepEqual(
    selectedSuites(plan(["apps/web/test/new-helper.ts"])),
    Object.keys(suites),
  );
  assert.equal(plan([], { fallback: true }).full, true);
});

test("multiple changes select the union", () => {
  assert.deepEqual(
    selectedSuites(
      plan([
        "apps/web/test/collaboration/browser.ts",
        "apps/web/test/git-integration.ts",
      ]),
    ),
    ["collaboration", "git"],
  );
});

test("shards are filled by recorded time", () => {
  const shards = pack(
    ["a", "b", "c", "d", "e"],
    (item) => ({ a: 60, b: 50, c: 40, d: 30, e: undefined })[item],
    { ms: 100, max: 4, unknown: 1 },
  );
  // e takes the median (50); 230 in all needs three shards.
  assert.deepEqual(
    shards.map(({ items }) => items),
    [["a"], ["b", "c"], ["d", "e"]],
  );
  assert.equal(
    pack(["a", "b"], () => 1_000, { ms: 1, max: 1, unknown: 0 }).length,
    1,
  );
  // A shard that already pays for a setup attracts suites that need it.
  const grouped = pack(
    ["x", "y", "z", "w"],
    () => 10,
    { ms: 20, max: 2, unknown: 0 },
    (item) => (item === "x" || item === "y" ? { build: 100 } : {}),
  );
  assert.ok(
    grouped.some(({ items }) => items.includes("x") && items.includes("y")),
  );
});

test("the unit matrix runs every selected test once", () => {
  const result = plan([], { fallback: true });
  const files = unitFiles(result);
  assert.equal(new Set(files).size, files.length);
  assert.deepEqual(files.sort(), repository.allTests());
  assert.ok(result.unit.some((shard) => shard.go));
});

test("PR diff uses the merge base and preserves deleted and renamed inputs", () => {
  const cwd = mkdtempSync(join(tmpdir(), "texfolia-ci-select-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-b", "main");
    git("config", "user.email", "ci@example.invalid");
    git("config", "user.name", "CI selector test");
    writeFileSync(join(cwd, "collaboration.ts"), "fixture");
    git("add", ".");
    git("commit", "-m", "base");
    git("checkout", "-b", "pr");
    git("mv", "collaboration.ts", "renamed.ts");
    git("commit", "-m", "rename suite input");
    const head = git("rev-parse", "HEAD");
    git("checkout", "main");
    writeFileSync(join(cwd, "unrelated-main.ts"), "base branch advanced");
    git("add", ".");
    git("commit", "-m", "advance main");
    assert.deepEqual(changedPaths("main", head, cwd).sort(), [
      "collaboration.ts",
      "renamed.ts",
    ]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("Turbo hashes follow workspace sources without waiting on builds", () => {
  const cwd = mkdtempSync(join(tmpdir(), "texfolia-ci-turbo-"));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
  const write = (path, value) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), value);
  };
  // CI points Turbo at a copy of this repository's config; the copy has its own.
  const { TURBO_ROOT_TURBO_JSON: _, ...baseEnv } = process.env;
  const turbo = (filter = [], tasks = ["test", "typecheck"], env = {}) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          join(root, "node_modules/.bin/turbo"),
          "run",
          ...tasks,
          "--dry=json",
          ...filter,
        ],
        {
          cwd,
          encoding: "utf8",
          env: { ...baseEnv, ...env },
        },
      ),
    );
  try {
    for (const path of [
      "package.json",
      "bun.lock",
      "turbo.json",
      "tsconfig.json",
      "bunfig.toml",
      ".gitignore",
      "apps/web/package.json",
      "apps/web/turbo.json",
      "go.work",
      "apps/compiler/go.mod",
      "apps/compiler/go.sum",
      "apps/compiler/turbo.json",
      "packages/tsconfig/package.json",
      "packages/tsconfig/base.json",
    ]) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      copyFileSync(join(root, path), join(cwd, path));
    }
    write("apps/compiler/main.go", "package main\n\nfunc main() {}\n");
    for (const path of [
      "apps/compiler/testdata/path-policy.json",
      "apps/compiler/compile.go",
      "apps/web/src/lib/etag.test.ts",
      "apps/web/src/db/index.ts",
    ])
      write(path, "base input");
    git("init", "-b", "main");
    git("config", "user.email", "ci@example.invalid");
    git("config", "user.name", "CI selector test");
    git("add", ".");
    git("commit", "-m", "base");
    const base = git("rev-parse", "HEAD");
    const hashes = Object.fromEntries(
      turbo().tasks.map((task) => [task.taskId, task.hash]),
    );
    // No type check or test waits for a build.
    for (const task of turbo().tasks)
      if (/#(test|typecheck)$/.test(task.taskId))
        assert.ok(
          !task.dependencies.some((dependency) =>
            dependency.endsWith("#build"),
          ),
          `${task.taskId} depends on ${task.dependencies.join(", ")}`,
        );
    for (const { path, invalidated, unchanged } of [
      {
        path: "apps/web/src/lib/etag.test.ts",
        invalidated: ["web#test"],
        unchanged: ["compiler#test"],
      },
      // The web app owns DB source and checks it directly.
      {
        path: "apps/web/src/db/index.ts",
        invalidated: ["web#test", "web#typecheck"],
        unchanged: ["compiler#test"],
      },
      {
        path: "apps/compiler/testdata/path-policy.json",
        invalidated: ["web#test", "compiler#test"],
        unchanged: [],
      },
      {
        path: "packages/tsconfig/base.json",
        invalidated: ["web#typecheck"],
        unchanged: ["compiler#test"],
      },
      {
        path: "apps/compiler/compile.go",
        invalidated: ["compiler#test"],
        unchanged: ["web#test"],
      },
    ]) {
      git("reset", "--hard", base);
      git("clean", "-fd");
      write(path, "changed input");
      git("add", ".");
      git("commit", "-m", "change input");
      const updated = Object.fromEntries(
        turbo().tasks.map((task) => [task.taskId, task.hash]),
      );
      for (const task of invalidated)
        assert.notEqual(updated[task], hashes[task], `${path}: ${task}`);
      for (const task of unchanged)
        assert.equal(updated[task], hashes[task], `${path}: ${task}`);
    }
    git("reset", "--hard", base);
    git("clean", "-fdx");
    const buildHash = (env) =>
      turbo(["--filter=web"], ["build"], env).tasks.find(
        (task) => task.taskId === "web#build",
      ).hash;
    const before = buildHash();
    assert.equal(buildHash({ UNRELATED_SECRET: "unused" }), before);
    assert.notEqual(buildHash({ VITE_TEST: "changed" }), before);
    write("apps/web/dist/server/.dev.vars", "GENERATED=true");
    assert.equal(
      buildHash(),
      before,
      "generated environment output must not invalidate its own build",
    );
    write("apps/web/.env.ci-test", "VITE_TEST=changed");
    assert.notEqual(
      buildHash(),
      before,
      "source environment files must invalidate the build",
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
  // About 1 s locally; a dozen turbo dry runs take about 9 s on a CI runner.
}, 30_000);

test("pushes to main select the full run", () => {
  const cwd = mkdtempSync(join(tmpdir(), "texfolia-ci-push-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-b", "main");
    git("config", "user.email", "ci@example.invalid");
    git("config", "user.name", "CI selector test");
    writeFileSync(join(cwd, "README.md"), "base");
    git("add", ".");
    git("commit", "-m", "base");
    const base = git("rev-parse", "HEAD");
    writeFileSync(join(cwd, "README.md"), "documentation only");
    git("commit", "-am", "docs");
    const outputs = join(cwd, "outputs");
    execFileSync(process.execPath, [join(root, "scripts/ci-select.mjs")], {
      cwd,
      env: {
        ...process.env,
        CI_BASE_SHA: base,
        CI_FULL_RUN: "true",
        GITHUB_OUTPUT: outputs,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const result = JSON.parse(
      readFileSync(outputs, "utf8").slice("plan=".length),
    );
    for (const key of [
      "full",
      "compiler",
      "typecheck",
      "build",
      "engine",
      ...Object.keys(suites),
    ])
      assert.equal(result[key], true, key);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("ci-timings creates missing output directories and merges shard files", () => {
  const cwd = mkdtempSync(join(tmpdir(), "texfolia-ci-timings-"));
  try {
    const output = join(cwd, ".ci-timings", "timings.json");
    const shard = join(cwd, "shard.json");
    writeFileSync(
      shard,
      JSON.stringify({
        version: 1,
        files: { "scripts/ci-select.test.mjs": 1234 },
        suites: { git: 4567 },
      }),
    );
    execFileSync(
      process.execPath,
      [join(root, "scripts/ci-timings.mjs"), output, output, shard],
      { cwd: root, stdio: ["pipe", "pipe", "pipe"] },
    );
    const merged = JSON.parse(readFileSync(output, "utf8"));
    assert.equal(merged.files["scripts/ci-select.test.mjs"], 1234);
    assert.equal(merged.suites.git, 4567);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
