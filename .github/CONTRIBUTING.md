# Contributing

Thanks for your interest in Texfolia. The project is pre-release and isn't
accepting pull requests yet. Bug reports and feature ideas are welcome as
[issues](https://github.com/texfolia/texfolia/issues/new/choose).

## Run it locally

Follow the [quick start](../README.md#quick-start) to start the local services and apps.

Each app and package has a README with its own commands:
[web](../apps/web/README.md), [docs](../apps/docs/README.md),
[compiler](../apps/compiler/README.md), and
[tsconfig](../packages/tsconfig/README.md).

## Before you push

CI runs the following commands after the [quick start](../README.md#quick-start)
setup. The full suite needs Linux for the compiler sandbox, a C compiler for
Go's race detector, Node.js 24 or newer for the docs, Python 3 and `unzip`.

```sh
bun run format:check
bun run lint
bun run typecheck
bun run test
bun run build
```

`bun run format` applies Bun fmt, go fmt and rustfmt. The check above only
reports differences. To test one workspace, use a Turbo filter
such as `bun run test --filter=web`. The [compiler guide](../apps/compiler/README.md)
shows how to run its tests in Docker on other hosts.

`bun run build` includes the production Worker. The [browser tests](../README.md#browser-tests)
use a separate preview build with local bindings. CI also runs the
[compiler integration tests](../apps/compiler/README.md) and
[LaTeX binding checks](../scripts/latex-core/README.md) when their inputs change.

Commit messages follow
[Conventional Commits](https://www.conventionalcommits.org), such as
`fix(app): keep the cursor after a remote edit`.

By contributing, you agree that your work is licensed under the
[MIT License](../LICENSE) and that you follow the
[code of conduct](CODE_OF_CONDUCT.md).
