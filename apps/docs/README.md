# Documentation site

The Next.js and Fumadocs app exports to `./out`. The `texfolia-docs` Worker
serves the export at [docs.texfolia.com](https://docs.texfolia.com). [cloudflare.config.ts](cloudflare.config.ts)
configures it.

The site has two parts, shown as sidebar tabs:

| Part       | URL            | Content                                                          | Source                     |
| ---------- | -------------- | ---------------------------------------------------------------- | -------------------------- |
| Docs       | `/`            | How to use Texfolia, task by task                                | `content/docs/(guide)/`    |
| Developers | `/developers/` | Docs for the public packages, and later integrations such as MCP | `content/docs/developers/` |

Contributor docs (architecture, CI, operations) are not published here. They
start in the [contributing guide](../../.github/CONTRIBUTING.md).

From the repository root:

```sh
bun dev --filter=docs
```

Open [localhost:4322](http://localhost:4322).

## Writing pages

Pages are Markdown or MDX with Fumadocs frontmatter (`title` and
`description`). Each part's `meta.json` sets its sidebar order; `"root": true`
makes it a tab. The `(guide)` folder name is a group, so its pages have no URL
prefix.

- **Docs** pages are for people using the app. Describe what they see and do:
  menus, settings, limits, and who can do what. Leave out file paths, tables,
  and internals; those belong in the contributor docs.
- **Developers** pages are for people building with Texfolia's packages. Each
  package has an overview with install and a quick start, guides where needed,
  and an API reference. Each package's README and `homepage` link here, so keep
  the URL `/developers/packages/<name>/`.

Link between pages with site paths, such as `/sharing/#share-links`. The
repository link check (`bun run test --filter=repo`) verifies them, including heading
fragments.

## Exports

- Client-side static search backed by `/api/search` (generated at build time)
- `/llms.txt`, grouped by part, `/llms-full.txt`, and per-page processed
  Markdown under `/llms.mdx/*.md`
- Trailing-slash URLs (for example `/sharing/`); Cloudflare's static asset
  handler redirects non-trailing-slash paths automatically

## Commands

```sh
bun run --cwd apps/docs dev          # Start local Next.js dev server on port 4322
bun run --cwd apps/docs build        # Export static site to ./out
bun turbo run preview --filter=docs      # Serve ./out in the local Workers runtime on port 4322
bun run test --filter=docs         # Smoke-test ./out in the local Workers runtime
bun run --cwd apps/docs typecheck    # Generate Fumadocs and Next.js types and check TypeScript
bun run --cwd apps/docs lint         # Run Bun lint
bun fmt --check apps/docs           # Check docs formatting from the repository root
```

Vercel builds previews with the command in `vercel.json`. It skips Turbo, which
needs the Go and Rust toolchains that Vercel's build image lacks.

Run `bun run deploy --filter=docs` from the repository root to build and deploy
the docs Worker. For the production cutover, verify that `docs.texfolia.com`
serves the new Worker before deploying the web app with updated links.
