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

The workflow publishes with the `NPM_TOKEN` repository secret: a granular npm
access token with read and write access to all packages, since a package that
isn't on npm yet can't be picked by name, and the `@texfolia` organization.
npm limits how long such a token lasts, so replace the secret when it expires.
A new package can only be published with a token.

After the first release, you can set up
[trusted publishing](https://docs.npmjs.com/trusted-publishers) for each
package on npmjs.com, using the `texfolia/texfolia` repository and the
`release.yml` workflow, and then remove the token. The workflow already has the
`id-token: write` permission and npm 11 that trusted publishing needs.

## Issues

Package issues use the "Toolchain package" issue form
(`.github/ISSUE_TEMPLATE/package.yml`). The `Label package issues` workflow
adds a `pkg: <name>` label for the package picked, such as `pkg: lint` or
`pkg: texfolia`. When you publish a new package, add it to the form's
dropdown, to the workflow's label list, and to the toolchain table in the
README.
