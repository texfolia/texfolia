# @texfolia/ui

Private. Texfolia's shadcn components (Base Nova style, Base UI primitives,
Tabler icons, neutral base color) and the theme they use. `apps/web` is the
only consumer; the package exists so that generic UI stays apart from app code.

```tsx
import { Button } from "@texfolia/ui/components/button";
import { useIsMobile } from "@texfolia/ui/hooks/use-mobile";
```

```css
/* An app's stylesheet: import the theme first, then add app tokens. */
@import "@texfolia/ui/globals.css";
```

`src/styles/globals.css` loads Tailwind, `tw-animate-css`, the shadcn layer and
`motion.css`, defines the `dark` variant and the shadcn tokens, and adds
`src/components` as a Tailwind source, so apps don't scan the package
themselves.

## Rules

- Components here import only npm packages and each other
  (`@texfolia/ui/components/*`), never app code. App behavior comes in through
  props.
- Keep files as the shadcn CLI writes them so `shadcn add --diff` stays useful.
- Add components from `apps/web` with `bunx --bun shadcn@latest add <name>`.
  The two `components.json` files send primitives here and blocks to
  `apps/web/src/components`.

See [docs/architecture/web-packages.md](../../docs/architecture/web-packages.md).
