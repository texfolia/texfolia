---
"texfolia": minor
---

Add `texfolia init [folder]`, which starts a local LaTeX project from one of the web app's built-in starters (`article`, `two-column`, `thesis`, `slides`). It asks which starter to use on a terminal, or takes `--template <id>`; `--list` shows the ids. It writes the starter's files and `texfolia.toml`, plus a `.gitignore` for LaTeX's build output and a VS Code extension recommendation, and writes nothing if any starter file already exists. The starters are built into the binary, so it works offline.
