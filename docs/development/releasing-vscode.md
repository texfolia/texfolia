# Releasing the VS Code extension

The Texfolia extension (`packages/vscode`, ID `texfolia.texfolia-vscode`) is
published to the
[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=texfolia.texfolia-vscode)
and [Open VSX](https://open-vsx.org/extension/texfolia/texfolia-vscode) by the
**Release VS Code extension** workflow (`.github/workflows/vscode-release.yml`).

Each release has nine VSIXes. Eight are platform-specific and bundle the native
`texfolia` binary in `bin/`, and the ninth is a universal VSIX without one:

| VS Code target                | Bundled binary               |
| ----------------------------- | ---------------------------- |
| `linux-x64`, `alpine-x64`     | `x86_64-unknown-linux-musl`  |
| `linux-arm64`, `alpine-arm64` | `aarch64-unknown-linux-musl` |
| `darwin-x64`                  | `x86_64-apple-darwin`        |
| `darwin-arm64`                | `aarch64-apple-darwin`       |
| `win32-x64`                   | `x86_64-pc-windows-msvc`     |
| `win32-arm64`                 | `aarch64-pc-windows-msvc`    |
| universal                     | none                         |

Linux uses the static musl builds, so the same binary runs on old glibc
distributions and on Alpine. VS Code installs the VSIX that matches the user's
platform, or the universal one when none matches (for example `linux-armhf`).
The binary is built from the same commit by the reusable `cli-build.yml`
workflow, which `cli-release.yml` also uses.

The extension isn't versioned by Changesets. It is in the `ignore` list of
`.changeset/config.json`, because the Marketplace only accepts plain `x.y.z`
versions, and the repository is in Changesets' `alpha` prerelease mode.

## Alpha: the pre-release channel

While Texfolia is in alpha, the workflow packages and publishes every VSIX
with `--pre-release`. The Marketplace and Open VSX show a **Pre-Release**
badge, and because no stable version exists yet, installing the extension
gets the latest pre-release. Version numbers stay plain `x.y.z`: keep the
minor odd for pre-releases (`0.1.0`, `0.1.1`, `0.3.0`), as VS Code
recommends, so a later stable line (`0.2.x` or `1.0.0`) always sorts apart.

For the first stable release, remove `--pre-release` from the package and
publish steps in `vscode-release.yml`, and bump to an even minor.

## Release

1. In a pull request, bump `version` in `packages/vscode/package.json`.
2. After it merges, tag `main` and push the tag:

   ```sh
   git switch main && git pull
   git tag texfolia-vscode@0.1.0
   git push origin texfolia-vscode@0.1.0
   ```

The workflow checks that the tag matches `package.json`, builds the binaries,
packages the VSIXes, uploads them as the `texfolia-vscode-vsix` artifact, and
publishes them to both registries. `--skip-duplicate` makes a rerun safe.

To check packaging without publishing, run the workflow by hand from the
Actions tab and leave **Publish** unchecked. Download the artifact to try a
VSIX:

```sh
code --profile "Texfolia Test" --install-extension texfolia-vscode-linux-x64-0.1.0.vsix
```

## Verify a release

On each supported platform, in a clean profile (`code --profile "Texfolia
Test"`), install from the Marketplace, open a folder with a `texfolia.toml`
and a `.tex` file, and check:

- **Texfolia: Show Output** reports `Starting Texfolia language server (bundled)`.
- Lint warnings appear in the Problems panel with source `texfolia`.
- **Format Document** follows the `[fmt]` table of `texfolia.toml` (for example
  `tabsize = 4` indents `\item` by four spaces even when the editor uses two).
- **Source Action… → Fix all auto-fixable Texfolia problems** applies the fixes.

## Accounts and secrets (one-time)

**Visual Studio Marketplace: trusted publishing, no token.** The workflow
publishes with `vsce publish --oidc`: GitHub Actions gives the job an OIDC
token, and the Marketplace exchanges it for a 15-minute session for the
`texfolia` publisher. Set it up once on the publisher's page at
[marketplace.visualstudio.com/manage](https://marketplace.visualstudio.com/manage):
add a trusted publishing policy for repository `texfolia/texfolia` and
workflow `vscode-release.yml`. The repository has no Marketplace token, and
shouldn't get one.

**Open VSX: one repository secret.**

- **`OVSX_PAT`**: sign in to [open-vsx.org](https://open-vsx.org) with GitHub,
  sign the Eclipse publisher agreement, create an access token, and create the
  namespace once with `npx ovsx create-namespace texfolia -p <token>`. Then
  claim ownership of the namespace by opening an issue in
  [EclipseFdn/open-vsx.org](https://github.com/EclipseFdn/open-vsx.org/issues),
  so the extension shows as verified.
  Add it under Settings → Secrets and variables → Actions.
