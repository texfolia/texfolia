# Contributing

Thanks for your interest in Texfolia. The project is pre-release and isn't
accepting pull requests yet. Bug reports and feature ideas are welcome as
[issues](https://github.com/texfolia/texfolia/issues/new/choose).

## Run it locally

Follow the [quick start](../README.md#quick-start). The
[contributor docs](../docs/README.md) cover local development, CI,
architecture, and how each feature works.

Each app and package has a README with its own commands:
[app](../apps/web/README.md), [web](../apps/web/README.md),
[compiler](../apps/compiler/README.md),
[contracts](../packages/contracts/README.md), [db](../packages/db/README.md),
[tsconfig](../packages/tsconfig/README.md).

## Before you push

Install Go, [Rust](https://rustup.rs) with rustup (it reads
`rust-toolchain.toml`), a C compiler, Python 3, and `unzip` to run the full
test suite. Turbo runs the Rust checks with the others.

```sh
bun run lint       # lint and formatting checks; changes no files
bun run typecheck
bun run test
```

`bun run format` formats every workspace: Oxfmt for TypeScript, JSON,
Markdown, YAML and TOML, `go fmt` for Go, and `cargo fmt` for Rust.
`bun run lint:fix` applies Oxlint's and clippy's automatic fixes.

CI also runs browser, database and engine suites for the areas a change
touches. Commit messages follow
[Conventional Commits](https://www.conventionalcommits.org), such as
`fix(app): keep the cursor after a remote edit`.

By contributing, you agree that your work is licensed under the
[MIT License](../LICENSE) and that you follow the
[code of conduct](CODE_OF_CONDUCT.md).
