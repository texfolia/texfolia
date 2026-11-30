# Documentation site

[docs.texfolia.com](https://docs.texfolia.com): Fumadocs + Next.js, exported
statically to `./out` and deployed as Cloudflare Workers static assets
(`texfolia-docs`; local runs use `texfolia-docs-local`).

The site has two parts, shown as sidebar tabs:

| Part       | URL            | Content                                                          | Source                     |
| ---------- | -------------- | ---------------------------------------------------------------- | -------------------------- |
| Docs       | `/`            | How to use Texfolia, task by task                                | `content/docs/(guide)/`    |
| Developers | `/developers/` | Docs for the public packages, and later integrations such as MCP | `content/docs/developers/` |

Contributor docs (architecture, CI, operations) are not published here. They
live in the repository's [`docs/`](../../docs/README.md) folder.

From the repository root:

```sh
bun run dev:docs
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
repository link check (`bun run check:repo`) verifies them, including heading
fragments.

## Exports

- Client-side static search backed by `/api/search` (generated at build time)
- `/llms.txt`, grouped by part, `/llms-full.txt`, and per-page processed
  Markdown under `/llms.mdx/*.md`
- Trailing-slash URLs (for example `/sharing/`); Wrangler's static asset handler
  redirects non-trailing-slash paths automatically

## Commands

```sh
bun run --cwd apps/docs dev          # Start local Next.js dev server on port 4322
bun run --cwd apps/docs build        # Export static site to ./out
bun run --cwd apps/docs preview      # Serve ./out locally via Wrangler on port 4322
bun run --cwd apps/docs test         # Run production-like smoke check against ./out
bun run --cwd apps/docs typecheck    # Generate Fumadocs/Next types and run tsc
bun run --cwd apps/docs lint         # Run Oxlint
bun run --cwd apps/docs format:check # Check formatting with Bun fmt
bun run --cwd apps/docs deploy       # Deploy ./out to Cloudflare Workers (texfolia-docs)
```
