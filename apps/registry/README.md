# Registry

The `@texfolia` [shadcn registry](https://ui.shadcn.com/docs/registry), served
at `https://ui.texfolia.com` (NAT-529). People install its items with
`npx shadcn add @texfolia/<item>`. User docs are at
[docs.texfolia.com/developers/components](https://docs.texfolia.com/developers/components/).

## How it works

The items are not copies. `registry.json` lists files in `apps/web`, and the app
uses the same files:

```text
apps/web/src/components/texfolia/  Public components, prop-driven
apps/web/src/hooks/use-pdf-*.ts     The PDF viewer's hooks
apps/web/src/lib/...                Helpers the items install, such as lib/pdf
```

Each file's `target` is its path under `apps/web/src`, so `#/` imports between
them resolve the same way in the app and in a consumer's project: the CLI
rewrites `#/components/ui/button` to the consumer's `ui` alias, `#/lib/pdf/layout`
to their `lib` alias, and so on. App wrappers, such as
`routes/project/$projectId/-components/pdf-preview.tsx`, add the app's theme,
shortcuts, SyncTeX and telemetry through props.

`test/registry.test.ts` keeps app code out of the items. Each file may import
only:

- shadcn primitives (`#/components/ui/*`) listed in `registryDependencies`;
- files in the same item, or in a `@texfolia/*` item it depends on;
- npm packages in `dependencies`, at the version `apps/web` uses, except React.

It also requires every file in `apps/web/src/components/texfolia` to be in an
item, so that folder holds only public code. CI runs it when `apps/web` or this
app changes.

## Commands

| Command          | What it does                                                    |
| ---------------- | --------------------------------------------------------------- |
| `bun run build`  | `shadcn build` into `dist/r`, plus the index page and headers   |
| `bun run test`   | Check every item's files, imports and dependencies              |
| `bun run dev`    | Build, then serve `dist` with Wrangler on port 4323             |
| `bun run deploy` | Deploy `dist` as the `texfolia-registry` Worker's static assets |

To try an item locally, build, serve `dist`, and point a test project's
`components.json` at it:

```json
{ "registries": { "@texfolia": "http://localhost:4323/r/{name}.json" } }
```

## Adding an item

1. Make the component prop-driven in `apps/web/src/components/texfolia/`, with
   no app imports. Keep an app wrapper for anything app-specific.
2. Add the item to `registry.json` with every file it installs.
3. Run `bun run test` and fix what it reports.

## Constraints

- The items import `@texfolia/*` packages from npm. They can't be installed
  until those packages are published (NAT-490), including the private ones
  (`latex-analysis`, `latex-symbols`, `latex-table`, `latex-math`).
- They need a Base UI shadcn style (such as `base-nova`): they pass Base UI's
  `render` prop to shadcn's primitives.
- `react-pdf` is pinned exactly: it pins `pdfjs-dist`, and the viewer loads the
  worker of the `pdfjs-dist` it lists.

## License

The registry's items are MIT licensed ([LICENSE](LICENSE)), although their
source files live in `apps/web`.
