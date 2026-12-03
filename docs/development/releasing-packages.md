# Releasing the npm packages

The toolchain packages are published to npm from this repository with
[Changesets](https://github.com/changesets/changesets). There are no
per-package repositories (NAT-511).

| Package                           | Folder                           |
| --------------------------------- | -------------------------------- |
| `texfolia`                        | `packages/cli`                   |
| `@texfolia/latex`                 | `packages/latex`                 |
| `@texfolia/lint`                  | `packages/lint`                  |
| `@texfolia/fmt`                   | `packages/fmt`                   |
| `@texfolia/codemirror-lang-latex` | `packages/codemirror-lang-latex` |

A workspace package is published when its `package.json` has no
`"private": true`. Everything else, including `@texfolia/synctex` and
`@texfolia/latex-prose` for now, stays private. Changesets still versions
private packages, but never publishes them. Apps and app-only packages are in
the `ignore` list of `.changeset/config.json`.

## Alpha releases

The repository is in Changesets' prerelease mode (`.changeset/pre.json`, tag
`alpha`), so releases are versioned `0.1.0-alpha.0`, `0.1.0-alpha.1`, and so
on, and published under npm's `alpha` dist-tag: people install them with
`npm install texfolia@alpha`. To make the first stable release, run
`bun changeset pre exit`, commit, and release as below; the next version PR
then bumps to `0.1.0` and publishes it as `latest`. Update the `@alpha`
install commands in the README and the package docs at the same time.

## Record a change

In a pull request that changes a published package, run `bun changeset`, pick
the packages and the bump, and write a sentence or two for the changelog.
Commit the file it adds under `.changeset/`.

While a package is below 1.0, a `minor` bump is for new features and breaking
changes, and a `patch` bump is for fixes.

## Release

1. Run the **Release** workflow from the Actions tab, on `main`. With pending
   changesets it opens, or updates, the "chore(release): version packages" pull
   request. It bumps versions, writes each package's `CHANGELOG.md`, and
   deletes the changesets.
2. Review and merge that pull request.
3. Run the **Release** workflow again. With no pending changesets, it runs
   `bun run release` (`scripts/release.mjs`), which:
   - builds the published packages
   - writes the exact versions of workspace dependencies (`workspace:*`) into
     their `package.json` files, because Changesets publishes with npm, which
     doesn't read Bun's `workspace:` versions
   - packs each package, checks the tarball has `README.md` and `LICENSE` and
     no `workspace:` versions left
   - installs the tarballs in a temporary project with npm and runs them on
     Node: every JavaScript entry point imports, `texfolia --version` prints
     the version, and `texfolia fmt` and `texfolia lint` work on standard input
   - runs `changeset publish`, which publishes each version that isn't on npm
     yet, with provenance, and tags it, such as `@texfolia/lint@0.2.0`
4. changesets/action pushes the tags and creates a GitHub release for each
   one, with that version's changelog.

To run the same checks locally without publishing, use
`bun run release:check`. It needs Node and npm on your `PATH`. If you stop it
partway, run `git checkout packages/*/package.json` to undo the pinned
versions.

## npm access

The workflow publishes with
[trusted publishing](https://docs.npmjs.com/trusted-publishers): npm accepts a
publish from the `release.yml` workflow of `texfolia/texfolia` without any
stored token, and adds provenance. Each package on npmjs.com has a trusted
publisher set to that repository and workflow.

npm only lets you add a trusted publisher to a package that already exists, so
a brand-new package's first version needs a token:

1. On npmjs.com, create a granular access token with read and write access to
   all packages (a package that isn't on npm yet can't be picked by name), with
   **Bypass two-factor authentication** checked, expiring in 7 days. Your
   account must be able to publish to the `@texfolia` organization.
2. Add it as the `NPM_TOKEN` repository secret and run the release.
3. Add the trusted publisher to the new package on npmjs.com (Settings →
   Trusted publishing → GitHub Actions: organization `texfolia`, repository
   `texfolia`, workflow `release.yml`).
4. Delete the `NPM_TOKEN` secret and the token.

## Issues

Package issues use the "Toolchain package" issue form
(`.github/ISSUE_TEMPLATE/package.yml`). The `Label package issues` workflow
adds a `pkg: <name>` label for the package picked, such as `pkg: lint` or
`pkg: texfolia`. When you publish a new package, add it to the form's
dropdown, to the workflow's label list, and to the toolchain table in the
README.
