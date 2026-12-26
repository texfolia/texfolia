# @texfolia/tsconfig

`@texfolia/tsconfig` holds the TypeScript settings that every workspace extends.

| Config                | Used by                   |
| --------------------- | ------------------------- |
| `base.json`           | The other configs         |
| `bun.json`            | Bun packages and the root |
| `library.json`        | Published package builds  |
| `react-library.json`  | React workspace libraries |
| `tanstack-start.json` | `apps/web`                |

Add the package to `devDependencies` and extend a config:

```json
{
  "extends": "@texfolia/tsconfig/bun.json"
}
```

Keep `paths`, `include`, and `exclude` in the workspace's own `tsconfig.json`.
Each workspace also installs the packages that its `types` name.

## Package sources

`base.json` sets `customConditions: ["@texfolia/source"]`. A workspace package
that builds to `dist` exports its `src` under that condition, so `bun check`
reads other packages' source and needs no build first. `library.json` sets
`customConditions: []`, so its declarations import
the other packages' builds. Tests read source the same way with
`bun test --conditions=@texfolia/source`.
