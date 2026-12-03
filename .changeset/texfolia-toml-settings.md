---
"@texfolia/latex": minor
"texfolia": minor
---

`texfolia.toml` gains `[compile]` (`main`, `engine`) and `[spelling]` (`language`, `grammar`), the project settings the Texfolia editor used to keep in its database. `@texfolia/latex` adds `editConfig` and `applyConfigEdit`, which change one key and keep the file's comments and layout as written, and the JSON Schema covers the new tables. The `texfolia` command and language server accept the new tables instead of reporting them as unknown keys.
