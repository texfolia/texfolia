# @texfolia/contracts

Schemas, types and constants that more than one app uses. The root entry holds:

- [`paths.ts`](src/paths.ts): the source, artifact and node name path policy.
- [`telemetry.ts`](src/telemetry.ts): plans, engines, and engine, job and
  browser preview timing.
- [`builds.ts`](src/builds.ts): compile job responses and the build snapshot,
  which the product app's server sends to its browser.

The product app and the Go compiler share one server-only entry:

- [`compiler.ts`](src/compiler.ts) (`@texfolia/contracts/compiler`): the compile
  wire schemas in Valibot, with [`archive.ts`](src/archive.ts), its archive codec.
  The Go compiler in `apps/compiler` implements the same layout.

The product app's user settings documents have their own entry:

- [`settings.ts`](src/settings.ts) (`@texfolia/contracts/settings`): Valibot
  schemas for settings.json and keybindings.json, which hold only overrides of
  the defaults. [`schemas/`](schemas) holds their JSON Schemas, generated with
  `bun run schemas` (`@texfolia/contracts/settings-json-schema`); a test fails
  when they drift. They can be hosted and referenced with `$schema` later.

One schema-free entry holds public plan pricing:

- [`plans.ts`](src/plans.ts) (`@texfolia/contracts/plans`): public plan names and
  monthly prices.

The package has no runtime dependencies besides its `valibot` peer. The product app
extends these schemas with fields it keeps to itself, such as its stored job
fields.

The Go engine cannot import TypeScript. Its path policy is checked against
[`fixtures/path-policy.json`](fixtures/path-policy.json), which this package's
tests and `apps/compiler/path_policy_test.go` both read.

## Commands

```sh
bun run --cwd packages/contracts test
bun run --cwd packages/contracts typecheck
```
