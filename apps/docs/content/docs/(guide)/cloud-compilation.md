---
title: Compile from your editor or CI
description: Build a local LaTeX project on Texfolia with one command and an API key.
---

Build your LaTeX project on Texfolia's TeX Live compiler from a terminal, VS
Code, Zed, or CI. You need Node.js 20 or later and a Texfolia account. You can
keep using your local LaTeX build commands alongside cloud compilation.

## Create a compile key

1. Sign in to Texfolia and open [Settings → Compile keys](https://app.texfolia.com/settings/compile-keys).
2. Enter a name such as `Paper CI` and select **Create key**.
3. Copy the key. Texfolia shows the full value once.
4. Set `TEXFOLIA_COMPILE_KEY` in your environment or add it as a CI secret.
   Keep the value out of project files and task definitions.

In Bash, enter the key at a hidden prompt and export it for commands you run
from that shell:

```sh
read -rs -p 'Texfolia compile key: ' TEXFOLIA_COMPILE_KEY
export TEXFOLIA_COMPILE_KEY
```

To stop a key from starting new builds, select **Revoke** beside it in
**Compile keys**. Each key draws from the same compile allowance as its owner's
web editor builds.

## Build a project

Install the Texfolia npm package. The standalone native binaries provide the
local formatting, linting, and language server commands.

```sh
npm install --global texfolia@alpha
```

From the directory containing your LaTeX project, run:

```sh
texfolia compile main.tex --output out/main.pdf
```

Replace `main.tex` with the path to your main document relative to the project
root. Use `--root <directory>` to build from a different directory. Use
`--engine xelatex` or `--engine lualatex` if your document needs it.
The default engine is `pdflatex`. Texfolia runs BibTeX or Biber as needed.

With Git installed, the command includes tracked files and unignored untracked
files under the project root. Outside a Git checkout, it walks the directory
and skips common TeX build outputs. Both modes skip hidden paths, symlinks,
`node_modules`, the root `out/` directory, the selected output file, and
common private key files. Keep the project root limited to files you intend to
send to Texfolia. Include the images, bibliography, and local packages your
document reads.

On success the command prints the PDF path. On a failed compile it prints the
compiler log to standard error and exits with status 1. Local command errors
exit with status 2. A failed build leaves the PDF from a previous build in place.

## Add a VS Code build task

Start VS Code from an environment that has `TEXFOLIA_COMPILE_KEY` and the
`texfolia` command on `PATH`. If VS Code is already running, quit it before
launching from that environment.

Add the task to `.vscode/tasks.json`. Run it with **Tasks: Run Build Task**.
[VS Code task documentation](https://code.visualstudio.com/docs/debugtest/tasks)

```json
{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "Compile LaTeX in Texfolia",
      "type": "shell",
      "command": "texfolia",
      "args": ["compile", "main.tex", "--output", "out/main.pdf"],
      "options": { "cwd": "${workspaceFolder}" },
      "windows": { "command": "texfolia.cmd" },
      "group": { "kind": "build", "isDefault": true },
      "problemMatcher": []
    }
  ]
}
```

## Add a Zed task

Start Zed from an environment that has `TEXFOLIA_COMPILE_KEY` and the
`texfolia` command on `PATH`. Add the task to `.zed/tasks.json`. Open the
command palette, run **task: spawn**, and select **Compile LaTeX in Texfolia**.
[Zed task documentation](https://zed.dev/docs/tasks)

```json
[
  {
    "label": "Compile LaTeX in Texfolia",
    "command": "texfolia",
    "args": ["compile", "main.tex", "--output", "out/main.pdf"],
    "cwd": "$ZED_WORKTREE_ROOT"
  }
]
```

## Save the PDF in GitHub Actions

Add `TEXFOLIA_COMPILE_KEY` as a repository secret. Save this workflow in
`.github/workflows/latex.yml`. Run **Build LaTeX** from the **Actions** tab.
Download **paper** from the completed run.

```yaml
name: Build LaTeX
on: workflow_dispatch
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: "24"
      - run: npm install --global texfolia@alpha
      - run: texfolia compile main.tex --output out/main.pdf
        env:
          TEXFOLIA_COMPILE_KEY: ${{ secrets.TEXFOLIA_COMPILE_KEY }}
      - uses: actions/upload-artifact@v7
        with:
          name: paper
          path: out/main.pdf
          if-no-files-found: error
```

For a custom client, see the [compile API reference](/developers/compile-api/).
