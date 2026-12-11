# Project templates

## Organization templates

In **Settings → Organizations**, owners and admins can save a draft from an
organization project. The draft captures all saved source files, up to 10 MiB
total. After reviewing the files and confirming redistribution rights, publish
the template and share its link. Anyone with the link can view the published
template and sign in to create a personal project from it.

Unpublishing returns the template to drafts. Existing projects keep their files.

## Built-in templates

The built-in project starters. Each one is a plain folder, so the web app and
the CLI (`texfolia init`) can share them:

```text
starters/<id>/
  starter.toml   title, description, and order in the new-project list
  preview.png    the first page, rendered by `bun run --cwd apps/web templates:previews`
  files/         copied as-is into a new project, including its texfolia.toml
```

Only `files/` is copied. Every starter ships a `texfolia.toml` whose
`[compile] main` names a file in `files/`.

After you add or edit a starter:

```sh
bun run --cwd apps/web templates:previews [id...]   # needs Docker; TEXLIVE_IMAGE picks the image
bun run --cwd apps/web templates:generate           # rewrites starters.json and catalog.ts
```

The native `texfolia` binary embeds `starters/*/` at build time (see
`crates/texfolia_cli/build.rs`), and its tests check it against
`starters.json`.

The public `/templates` pages on texfolia.com and the new-project dialog both
read `starterCatalog`, which also lists each starter's file paths and its
`[compile]` main file and engine.

The web Worker has no file system, so the server imports the generated
`starters.json` (`#/lib/templates`), and the browser imports
`catalog.ts` (`#/lib/templates/catalog`), which has titles and preview
images but no files. A test fails when either is out of date.

## License

The template feature code is MIT. The starter files under `starters/` are original and
dedicated to the public domain under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/), so a project
made from one carries no license terms. They are generic layouts: none is an
official journal, publisher, or university template.
