---
title: Compiling
description: Main document, TeX engines, packages, problems, and build logs.
---

Texfolia compiles your project with TeX Live and shows the PDF beside your
source.

## Start a build

- **Mod+S** saves and compiles. To only save, turn off **Compile after saving**
  in [Settings](/settings/#preferences).
- **Save & compile** (**Mod+Shift+B**) always compiles.
- **Clean build** compiles from scratch, ignoring cached files from earlier
  builds.
- Select the compile state in the status bar.

A build uses the project exactly as it is when you start it, including edits by
other people. If someone edits while it runs, the PDF still shows that one
moment, and Texfolia says that newer edits aren't in it.

A failed build leaves the last good PDF in place. The next successful build
replaces it: Texfolia keeps the files of one successful build per project.

Everyone in the project sees the same build. Generated files appear under `out`
in **Files**.

## Main document

Texfolia compiles one main document. A star marks it in **Files**. To change it,
right-click a `.tex` file and choose **Set as main document**, or use the
command palette or **Settings → Project → Compile**. The choice is saved as
`main` under `[compile]` in the project's [`texfolia.toml`](/settings/#texfoliatoml),
so it's shared with everyone in the project, and follows the file when you
rename or move it in Texfolia.

Without a choice, or while the chosen file is missing, the main document is
`main.tex`, or else the first `.tex` file, starting from the outermost folders.

## Engines

Each project uses one engine: **pdfLaTeX** (the default), **XeLaTeX**, or
**LuaLaTeX**. Editors change it in **Settings → Project → Compile**, which saves
it as `engine` under `[compile]` in `texfolia.toml`, so it applies to everyone
in the project. The first build after a change starts from
scratch.

Builds run latexmk, which runs BibTeX, Biber, and makeindex when your document
needs them.

## Packages

Texfolia uses TeX Live 2025 with a broad set of packages, including the
`latexextra` and `bibtexextra` collections, so packages such as biblatex,
cleveref, and titlesec are available. A package that isn't installed fails the
build with TeX's usual "File not found" error.

For security, documents can't run commands: shell escape is off, and
`latexmkrc` files in the project are ignored.

## Time limits

Your plan sets the compile timeout. See [Pricing](https://app.texfolia.com/pricing)
for current limits. Compiling on every plan is subject to fair use.

## Problems and logs

**Problems** lists errors and warnings from the editor and from the last build.
Select one to jump to its line. **Fix with AI** puts the problem in the
agent's message box for you to send.

**Logs** lists the project's 10 most recent builds. Select one to see its raw
TeX log and a timeline of its steps, in your local time. A log longer than
512 KiB is cut in the middle; Texfolia keeps the whole log with the build. Anyone who can open the
project can read its logs.

## Word count

The status bar shows the main document's word count, including files it pulls in
with `\input` and `\include`. It follows texcount's rules: it counts the text in
the document body, and counts headings and captions separately.
