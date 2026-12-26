# npm releases

Use `bun changeset` for user-facing package changes. Keep the prerelease state
and its versioned changesets together until the alpha ends.

Run `bun scripts/release.mjs --check` to build the packages and native CLI,
pack the npm tarballs and test them in a temporary Node project. The check
does not publish anything.

The manual [Release workflow](../.github/workflows/release.yml) uses Changesets
to open the version pull request. Its version step also updates the Cargo
workspace, platform dependencies and lockfiles to match the npm CLI.
After it merges, run the workflow again to publish. The
[CLI release workflow](../.github/workflows/cli-release.yml) handles the
platform binaries.
