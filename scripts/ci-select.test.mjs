import { test } from "bun:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { changedPaths, selectChecks, suites } from "./ci-select.mjs";

function selectedSuites(plan) {
  return Object.keys(suites).filter((name) => plan[name]);
}

test("documentation keeps repository checks but skips package tests and browsers", () => {
  const plan = selectChecks([
    "apps/docs/content/docs/(guide)/projects.md",
    "docs/features/projects.md",
    "apps/web/src/lib/builds/README.md",
  ]);
  for (const key of [
    "full",
    "compiler",
    "docs",
    "web-checks",
    "registry",
    "package-checks",
    "production-assets",
    "postgres",
    "browser",
    "engine",
  ])
    assert.equal(plan[key], false, key);
});

test("docs app code changes run docs checks without web, compiler, or browser suites", () => {
  const plan = selectChecks(["apps/docs/src/app/layout.tsx"]);
  assert.equal(plan.docs, true);
  assert.equal(plan["package-checks"], true);
  for (const key of [
    "full",
    "compiler",
    "web-checks",
    "production-assets",
    "postgres",
    "browser",
    "engine",
  ])
    assert.equal(plan[key], false, key);
});

test("registry changes check the registry without web, compiler, or browser suites", () => {
  const plan = selectChecks(["apps/registry/registry.json"]);
  assert.equal(plan.registry, true);
  for (const key of [
    "full",
    "compiler",
    "docs",
    "web-checks",
    "package-checks",
    "production-assets",
    "postgres",
    "browser",
    "engine",
  ])
    assert.equal(plan[key], false, key);
});

test("app changes check the registry, which publishes app files", () => {
  assert.equal(
    selectChecks(["apps/web/src/components/texfolia/word-count.tsx"]).registry,
    true,
  );
  assert.equal(selectChecks(["apps/compiler/compile.go"]).registry, false);
});

test("Go-only changes run compiler and engine checks without browser or database suites", () => {
  const plan = selectChecks(["apps/compiler/compile.go"]);
  assert.deepEqual(selectedSuites(plan), [
    "compile-engine",
    "workspace-upload",
  ]);
  assert.equal(plan.compiler, true);
  assert.equal(plan.engine, true);
  assert.equal(plan.browser, false);
  assert.equal(plan["package-checks"], true);
  assert.equal(plan["web-checks"], false);
  assert.equal(plan.postgres, false);
  assert.equal(plan["production-assets"], false);
});

test("shared contract fixtures run every check", () => {
  const plan = selectChecks(["packages/contracts/fixtures/path-policy.json"]);
  assert.equal(plan.full, true);
  assert.equal(plan.compiler, true);
  assert.equal(plan["web-checks"], true);
});

test("web unit-only changes skip integration and production assets", () => {
  const plan = selectChecks(["apps/web/src/lib/shortcuts/shortcuts.test.ts"]);
  assert.equal(plan["web-checks"], true);
  assert.equal(plan.compiler, false);
  assert.equal(plan.postgres, false);
  assert.equal(plan.browser, false);
  assert.equal(plan.engine, false);
  assert.equal(plan["production-assets"], false);
});

test("every mapped test input selects its owners and required setup", () => {
  for (const suite of Object.values(suites)) {
    for (const input of suite.inputs) {
      const path = `apps/web/test/${input}${input.endsWith("/") ? "worker.ts" : ""}`;
      const plan = selectChecks([path]);
      const owners = Object.entries(suites).filter(([, candidate]) =>
        candidate.inputs.includes(input),
      );
      assert.deepEqual(
        selectedSuites(plan),
        owners.map(([name]) => name),
        path,
      );
      const jobOwners = (job) =>
        owners.flatMap(([, owner]) =>
          (owner.job ?? "postgres") === job ? [owner] : [],
        );
      for (const job of ["postgres", "browser", "engine"])
        assert.equal(plan[job], jobOwners(job).length > 0, `${path}: ${job}`);
      for (const setup of ["build", "browser"])
        assert.equal(
          plan[`postgres-${setup}`],
          jobOwners("postgres").some((owner) => Boolean(owner[setup])),
          `${path}: ${setup}`,
        );
    }
  }
});

test("production asset test changes need the production build and browser", () => {
  const plan = selectChecks(["apps/web/test/production-assets.ts"]);
  assert.equal(plan["production-assets"], true);
  assert.equal(plan.postgres, false);
  for (const input of ["login.ts", "pdf-fixture.ts"])
    assert.equal(
      selectChecks([`apps/web/test/${input}`])["production-assets"],
      true,
      input,
    );
});

test("every selected suite runs in its own job", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );
  const jobs = Object.fromEntries(
    workflow
      .split(/^jobs:$/m)[1]
      .split(/^ {2}(?=[\w-]+:$)/m)
      .slice(1)
      .map((job) => [job.slice(0, job.indexOf(":")), job]),
  );
  for (const [name, { job = "postgres" }] of Object.entries(suites))
    for (const [id, source] of Object.entries(jobs))
      assert.equal(
        source.includes(`if: fromJSON(needs.select.outputs.plan)['${name}']`),
        id === job && job !== "browser",
        `${name} in ${id}`,
      );
});

test("browser shards cover every browser suite once and omit empty shards", () => {
  const plan = selectChecks(["apps/web/src/routes/index.tsx"]);
  const names = plan["browser-matrix"].flatMap(({ suites }) =>
    suites.split(" "),
  );
  const expected = Object.keys(suites).filter(
    (name) => suites[name].job === "browser",
  );
  assert.deepEqual(names.sort(), expected.sort());
  const { scripts } = JSON.parse(
    readFileSync(new URL("../apps/web/package.json", import.meta.url), "utf8"),
  );
  for (const name of names) assert.ok(scripts[`test:${name}`], name);
  assert.deepEqual(
    selectChecks(["apps/web/test/synctex.ts"])["browser-matrix"],
    [{ shard: "editor", suites: "synctex" }],
  );
});

test("runtime web changes keep every integration suite", () => {
  for (const path of [
    "apps/web/src/components/editor.tsx",
    "apps/web/public/logo.svg",
    "apps/web/vite.config.ts",
  ]) {
    const plan = selectChecks([path]);
    assert.deepEqual(selectedSuites(plan), Object.keys(suites), path);
    assert.equal(plan["production-assets"], true, path);
  }
});

test("shared, lockfile, CI, environment, schema, and unknown root changes select everything", () => {
  for (const path of [
    "packages/db/src/index.ts",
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
    const plan = selectChecks([path]);
    assert.equal(plan.full, true, path);
    assert.equal(plan.compiler, true, path);
    assert.equal(plan["web-checks"], true, path);
    assert.equal(plan["production-assets"], true, path);
    assert.deepEqual(selectedSuites(plan), Object.keys(suites), path);
  }
});

test("unmapped test helpers fall back to all integration suites", () => {
  assert.deepEqual(
    selectedSuites(selectChecks(["apps/web/test/new-helper.ts"])),
    Object.keys(suites),
  );
  assert.equal(
    selectChecks(["apps/web/test/new-helper.ts"])["production-assets"],
    true,
  );
  assert.equal(selectChecks([], { fallback: true }).full, true);
});

test("multiple changes select the union", () => {
  assert.deepEqual(
    selectedSuites(
      selectChecks([
        "apps/web/test/collaboration/browser.ts",
        "apps/web/test/ai-assistant.ts",
      ]),
    ),
    ["assistant", "collaboration"],
  );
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

test("real Turbo filtering and hashes cover package and cross-package inputs", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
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
  const turbo = (
    filter = [],
    tasks = ["test", "typecheck", "lint", "format:check"],
    env = {},
  ) =>
    JSON.parse(
      execFileSync(
        join(root, "node_modules/.bin/turbo"),
        ["run", ...tasks, "--dry=json", ...filter],
        {
          cwd,
          encoding: "utf8",
          env: { ...process.env, ...env },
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
      "apps/docs/package.json",
      "apps/docs/turbo.json",
      "packages/contracts/package.json",
      "packages/db/package.json",
      "packages/tsconfig/package.json",
      "packages/tsconfig/base.json",
    ]) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      copyFileSync(join(root, path), join(cwd, path));
    }
    write("apps/compiler/main.go", "package main\n\nfunc main() {}\n");
    for (const path of [
      "packages/contracts/fixtures/path-policy.json",
      "apps/compiler/compile.go",
      "apps/web/src/lib/shortcuts/shortcuts.test.ts",
      "packages/db/src/index.ts",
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
    for (const [path, expectedPackages, invalidated] of [
      ["apps/docs/content/docs/(guide)/compiling.md", [], []],
      [
        "apps/docs/src/app/layout.tsx",
        ["docs"],
        ["docs#typecheck", "docs#test"],
      ],
      [
        "apps/compiler/compile.go",
        ["compiler"],
        ["compiler#test", "compiler#lint"],
      ],
      ["apps/web/src/lib/shortcuts/shortcuts.test.ts", ["web"], ["web#test"]],
      [
        "packages/contracts/fixtures/path-policy.json",
        ["@texfolia/contracts", "@texfolia/db", "compiler", "docs", "web"],
        ["@texfolia/contracts#test", "compiler#test", "web#typecheck"],
      ],
      [
        "packages/db/src/index.ts",
        ["@texfolia/contracts", "@texfolia/db", "compiler", "docs", "web"],
        ["web#test", "web#typecheck"],
      ],
      [
        "packages/tsconfig/base.json",
        ["@texfolia/contracts", "@texfolia/db", "compiler", "docs", "web"],
        [
          "@texfolia/contracts#typecheck",
          "@texfolia/db#typecheck",
          "web#typecheck",
          "docs#typecheck",
        ],
      ],
      [
        ".github/workflows/ci.yml",
        ["@texfolia/contracts", "@texfolia/db", "compiler", "docs", "web"],
        [],
      ],
    ]) {
      git("reset", "--hard", base);
      git("clean", "-fd");
      write(path, "changed input");
      git("add", ".");
      git("commit", "-m", "change input");
      const outputs = join(cwd, "outputs");
      execFileSync(process.execPath, [join(root, "scripts/ci-select.mjs")], {
        cwd,
        env: {
          ...process.env,
          CI_BASE_SHA: base,
          CI_FULL_RUN: "false",
          GITHUB_OUTPUT: outputs,
        },
      });
      const plan = JSON.parse(
        readFileSync(outputs, "utf8").slice("plan=".length),
      );
      const result = turbo(plan.full ? [] : ["--affected"], undefined, {
        TURBO_SCM_BASE: base,
      });
      const packages = plan["package-checks"]
        ? [
            ...new Set(
              result.tasks
                .filter(
                  (task) => task.command && task.command !== "<NONEXISTENT>",
                )
                .map((task) => task.package),
            ),
          ].sort()
        : [];
      assert.deepEqual(packages, expectedPackages, path);
      const updated = Object.fromEntries(
        result.tasks.map((task) => [task.taskId, task.hash]),
      );
      for (const task of invalidated)
        assert.notEqual(updated[task], hashes[task], [path, task].join(": "));
      if (path === "packages/tsconfig/base.json")
        assert.equal(updated["compiler#test"], hashes["compiler#test"]);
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
});

test("pushes to main select the full run", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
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
    const plan = JSON.parse(
      readFileSync(outputs, "utf8").slice("plan=".length),
    );
    for (const key of [
      "full",
      "compiler",
      "package-checks",
      "production-assets",
      "postgres",
      ...Object.keys(suites),
    ])
      assert.equal(plan[key], true, key);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
