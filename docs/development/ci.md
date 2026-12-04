# CI selection and caches

The CI workflow runs on pull requests and on every push to `main`. The
`Select checks` job computes one plan with full Git history. Lint, type
checking, builds, unit tests, integration suites, and the LaTeX engine then run
as separate jobs at the same time. None of them waits for another's build.

A newer push to a pull request cancels that pull request's older run. Runs on
`main` are never canceled, so each commit there has its own result.

On pull requests, the selector diffs against the pull request base SHA. Selection
uses the merge-base diff, including deleted paths and both sides of renames.
Missing history selects every check.

On pushes to `main`, the workflow sets `CI_FULL_RUN=true` and every check runs.
Each commit on `main` is checked as merged, which catches breakage from merge
order or direct pushes that a pull request diff would miss. These runs also
record test durations (see [Shards](#shards)).

## Jobs

| Job                  | Runs                                                                                     | When                                             |
| -------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Lint                 | `bun run check:repo`, `bun run lint:js`, `bun fmt --check`, and Go lint and formatting   | Always; Go only for compiler changes             |
| Typecheck            | `turbo run typecheck`, which is `bun check` in every workspace                           | Changes in `apps/web`, `apps/docs`, or a package |
| Build                | `turbo run build`, and the docs smoke test                                               | Same as Typecheck                                |
| Unit tests           | The unit test files the change can reach, in shards, plus `go test` for compiler changes | When any test is reachable                       |
| Integration          | The selected browser and database suites, in shards                                      | When any suite is selected                       |
| LaTeX engine suites  | The suites that need the real compiler                                                   | Compiler changes or engine suites                |
| Compiler integration | `go test -tags integration` against the compiler image                                   | Same as LaTeX engine suites                      |

Type checks and unit tests read workspace packages from source. Each package
that builds to `dist` also exports its `src` under the `@texfolia/source`
condition. `packages/tsconfig/base.json` sets that condition for `bun check`,
and unit tests run with `bun test --conditions=@texfolia/source`. So neither
needs a build first. Builds and the published packages still use `dist`, and
the release script drops the condition from the published manifest.

Turbo still hashes each type check and test with its dependencies' sources,
through a `transit` task that depends on `^transit`. A change to a package
therefore reruns the checks of every workspace that uses it.

For scoped pull requests, Typecheck and Build use `--affected` with
`TURBO_SCM_BASE` set to the pull request base SHA.

## Unit test selection

`scripts/ci-graph.mjs` builds the runtime import graph from every unit test
file (`*.test.*` and `*.spec.*` outside `.agents/`). It reads imports with Bun's
transpiler, follows relative imports, `tsconfig.json` paths, `new URL(…,
import.meta.url)` workers, and `@texfolia/*` packages to their source. Type-only
imports don't count, since they can't change a test's result.

A changed file selects every test that imports it, directly or through other
modules. A changed module that no test imports selects nothing. A changed file
that isn't a module, such as a fixture read from disk, selects every test in its
workspace. A changed `package.json` or `tsconfig.json` also selects the tests of
every workspace that depends on that one. Documentation selects nothing.

`bun test --changed` isn't used: it doesn't follow imports into other
workspace packages.

## Integration suite selection

Runtime web changes select every suite and production-assets, because browser
suites exercise the whole app. So does a change to a package `web` depends on,
outside the package's tests, `test/`, `bench/`, and `scripts/`. Changes confined to a
mapped integration test select only its owners in the table below. Unknown web
test helpers select every suite. Any change to the compiler selects the engine
suites.

Changes to the lockfile, root configuration, CI configuration, root scripts,
`packages/tsconfig`, environment files, Wrangler configuration, generated
binding types, or schema files select the full run. Unknown root inputs also
select everything. Changes confined to Rust (`crates/`, `Cargo.toml`,
`Cargo.lock`, `rust-toolchain.toml`) run only Lint here; the
[Rust workflow](#rust) checks them. Changes confined to documentation (`apps/docs/content/docs/`,
`docs/`, `README.md`, `.agents/`, `.zed/`, `LICENSE`) run only Lint. Changes to
`apps/docs` app code or tooling select the docs type check, static build
(`./out`), and smoke check (which verifies routes, trailing-slash redirects,
static search, and `llms.txt` against Wrangler's static assets server) without
web, compiler, or browser suites. Production deploys export `./out` and deploy
the `texfolia-docs` Worker with `bun run --cwd apps/docs deploy`.

`scripts/ci-select.mjs` defines each suite's inputs, the commands that run it,
and what its shard must set up: Postgres (`db`), the production build
(`build`), or Chromium (`browser`).

| Suite                   | Test inputs under `apps/web/test`                                                      | Job          | Postgres | Production build | Chromium |
| ----------------------- | -------------------------------------------------------------------------------------- | ------------ | -------- | ---------------- | -------- |
| settings                | `settings.ts`                                                                          | Integration  | Yes      | No               | No       |
| pricing                 | `pricing.ts`                                                                           | Integration  | Yes      | Yes              | Yes      |
| login                   | `login.ts`                                                                             | Integration  | No       | No               | Yes      |
| editor-keymaps          | `editor-keymaps.ts`, `editor-keymaps/`                                                 | Integration  | No       | No               | Yes      |
| spelling                | `spelling.ts`, `spelling/`                                                             | Integration  | No       | No               | Yes      |
| synctex                 | `synctex.ts`, `fixtures/synctex/`, `editor-runtime/`                                   | Integration  | No       | No               | Yes      |
| themes                  | `theme-preview.ts`, `editor-runtime/`                                                  | Integration  | No       | No               | Yes      |
| editor-runtime          | `editor-runtime.ts`, `editor-runtime/`, `pdf-fixture.ts`                               | Integration  | No       | No               | Yes      |
| editor-features         | `editor-features.ts`, `editor-runtime/`, `pdf-fixture.ts`                              | Integration  | No       | No               | Yes      |
| workspace-accessibility | `workspace-accessibility.ts`, `editor-runtime/`, `pdf-fixture.ts`                      | Integration  | No       | No               | Yes      |
| visual-editor           | `visual-editor.ts`, `editor-runtime/`, `pdf-fixture.ts`                                | Integration  | No       | No               | Yes      |
| compile-engine          | `compile-engine.ts`                                                                    | LaTeX engine | Yes      | No               | No       |
| workspace-upload        | `workspace-upload.ts`, `editor-runtime/`                                               | LaTeX engine | Yes      | No               | Yes      |
| database                | `postgres.ts`, `postgres/`                                                             | Integration  | Yes      | No               | No       |
| compile-route           | `compile-route.ts`, `compile-route/`                                                   | Integration  | Yes      | No               | No       |
| ai-billing              | `ai-billing.ts`                                                                        | Integration  | Yes      | No               | No       |
| assistant               | `ai-assistant.ts`                                                                      | Integration  | Yes      | Yes              | Yes      |
| collaboration           | `collaboration.ts`, `collaboration/`, `collaboration-cache.ts`, `collaboration-cache/` | Integration  | Yes      | No               | Yes      |
| workspace-metadata      | `workspace-metadata.ts`                                                                | Integration  | Yes      | Yes              | Yes      |
| ui-overhaul             | `ui-overhaul.ts`, `pdf-fixture.ts`                                                     | Integration  | Yes      | Yes              | Yes      |
| git                     | `git-integration.ts`, `git/`                                                           | Integration  | Yes      | No               | No       |
| source-storage          | `source-storage.ts`, `source-storage/`, `worker-integration.ts`                        | Integration  | Yes      | No               | No       |
| projects                | `projects.ts`, `projects/`, `worker-integration.ts`                                    | Integration  | Yes      | No               | No       |
| production-assets       | `production-assets.ts`, `login.ts`, `pdf-fixture.ts`                                   | Integration  | No       | Yes              | Yes      |

The selection job logs its plan. `scripts/ci-select.test.mjs` covers the
selection rules; `bun run test:unit` runs it with every other unit test.

`test:billing` stays outside CI because it needs Stripe sandbox credentials.

## Shards

Unit tests and integration suites are split into shards of similar recorded
duration. Each item goes, longest first, to the shard that would finish
soonest. A suite also counts the setup its shard doesn't have yet, so suites
that need Postgres, the production build, or Chromium tend to share shards.
The number of shards follows the total: about 60 s of unit tests per shard (up
to 4), and about 75 s of suites per shard (up to 8). A shard of unit tests runs
its files with `bun test --parallel`, slowest first.

Durations come from `.ci-timings/timings.json`, restored from the Actions cache
that the latest `main` run saved. Each shard on `main` uploads what it measured,
and the `Record test timings` job merges it in and saves a new cache entry.
Tests and suites that no longer exist drop out. When no cache exists,
`scripts/ci-timings.json` is the starting point. A test without a recorded time
counts as the median.

## LaTeX engine

Two jobs run against the compiler image: `LaTeX engine suites` and
`Compiler integration`. Each builds `apps/compiler/Dockerfile` on top of the
TeX Live base published to GHCR (`.github/actions/compiler-image`). Docker
builds into its own image store in the background while the job starts
Postgres and MinIO and installs dependencies. Pulling the base takes about
100 s and sets the jobs' pace. When the base for the current
`texlive.profile` isn't published yet, the suites job publishes it from
`main` with Buildx and the GitHub Actions cache, and a pull request builds
TeX Live from source, which takes about ten minutes.

`Compiler integration` runs `go test -tags integration` with the tests in
parallel: every engine builds a paper with a bibliography, and documents try
to run commands and read another project. A compile is warm only on the slot
that last built its project, so the job starts the compiler with
`COMPILE_SLOTS=16`, more slots than the tests have projects. The endless
document test runs alone, since it times the answer.

## Rust

`.github/workflows/latex-core.yml` checks the Cargo workspace in `crates/`. It
runs on changes to the crates, Cargo and toolchain files, `@texfolia/latex`,
`@texfolia/lint`, `texfolia` (`packages/cli`), `scripts/latex-core/`, the
lockfile, and the root `package.json`, `turbo.json` and CI setup.

Turbo discovers the crates through `futureFlags.experimentalCargoWorkspaces`.
Each crate is a package named after it, with edges from its path
dependencies, and `rust-workspace` (named in `[workspace.metadata]`) depends
on all of them. Every step goes through Turbo:

| Step                    | Turbo task                                                        | Runs                                                                  |
| ----------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| Formatting, lint, tests | `turbo run format:check lint test --filter=rust-workspace`        | `cargo fmt --check`, Clippy with `-D warnings`, release-mode tests    |
| TypeScript packages     | `turbo run test --filter=@texfolia/latex --filter=@texfolia/lint` | Their `bun test` suites                                               |
| Parity                  | `turbo run latex-core:parity`                                     | Native and WASM diagnostics against the TypeScript packages           |
| Browser gate            | `turbo run latex-core:bench`                                      | Lint latency and incremental rescan limits in Chromium (never cached) |

`turbo.json` holds the strict `rust-workspace` commands, all with
`--locked`. The parity check depends on `texfolia_node#build`, Cargo's
debug `cdylib`, which it loads in place, and on `texfolia_wasm#bindings`.
`texfolia_wasm#build` builds the `wasm` profile for `wasm32-unknown-unknown`,
and `bindings` runs `wasm-bindgen` into a cleared `target/texfolia-wasm`.
Turbo hashes each Rust task with its crate's local dependency sources, the
Cargo files, `Cargo.lock`, the `rustc -vV` output, and Cargo's environment, so
an edit to `texfolia_core` reruns every Rust task and both bindings. It caches
only final artifacts, not `target/`; the job also caches `target/` and the
registry for incremental builds.

The CLI release workflow (`cli-release.yml`) still calls Cargo directly, once
per target triple.

Other jobs never run Rust tasks. With Cargo discovery on, Turbo runs
`cargo metadata` for `--affected` and for filters such as `web^...`, which on
a runner installs the pinned toolchain and downloads every crate. So the
shared setup action, unless given `cargo: "true"`, points
`TURBO_ROOT_TURBO_JSON` at a copy of `turbo.json` without the flag
(`scripts/turbo-without-cargo.mjs`). Task hashes don't change. Bun code uses
the WASM build checked in to `packages/lint/src/wasm`; refresh it with
`bun run --cwd packages/lint build:wasm`.

## Lint

`bun run lint:js` runs Oxlint with every category except nursery, the import,
React, accessibility, promise, Node, JSDoc and Jest plugins, and type-aware
rules. `.oxlintrc.json` lists each rule that stays off and why: it contradicts
another rule or the formatter, forbids something the code uses on purpose, or
its fix changes behaviour. `bunfig.toml` configures formatting.

`bun run check:repo` also checks that links between Markdown files reach an
existing file and heading.

## Cache behavior

The `setup-bun` action installs the Bun version pinned in `package.json` and
caches the executable. The shared setup action adds the package download
cache and runs `bun install --frozen-lockfile`.

GitHub Actions restores Turbo artifacts from `.turbo/cache`. Each job keeps its
own archive. Integration and engine jobs share one keyed by the workspace
packages, Bun version, lockfile, and build configuration. Turbo still checks
each task's hash after restoration. The docs build caches its static export,
which is what the smoke test and deployment consume.

Turbo uses strict environment mode for cacheable tasks. Web builds hash their
Cloudflare, Wrangler, Vite, and public environment variables. Development and
deployment tasks receive the caller’s full environment. The Go tests hash
their path-policy fixture. Setup-go caches modules and compiled objects.

Chromium binaries are cached by runner OS, architecture, and Playwright version.
The installer also checks for the required Linux system libraries. The `.deb`
files it downloads are cached per runner image and Playwright version, since
a slow Ubuntu mirror once stalled a shard for ten minutes.
