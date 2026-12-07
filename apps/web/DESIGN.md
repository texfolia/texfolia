# Design System: Texfolia web

Mechanically enforced rules (`space-x/y`, palette colors, raw hex, `dark:` overrides, `asChild`, `sonner`, icon library, `Cmd/Ctrl` literals, Tailwind-only CSS) are checked by `bun run check:repo`. This file holds only irreducible design judgment calls.

## Creative North Star
- **Zed-style dense agentic workspace** on `base-rhea` (Base UI primitives in `@texfolia/ui`, Tabler icons, Inter Variable).
- **Black and white first:** Hierarchy comes from ink weight, size, `muted-foreground`, and 1px hairlines. Buttons are never indigo.
- **Brand accent budget:** At most one `brand` use per view (text, thin stroke, or `<= bg-brand/10` tint; never a solid fill). Links stay `foreground` with underline.
- **Theme authority:** Every app route (`/project/*`, `/projects`, `/settings/*`) inherits the user's selected editor theme via semantic CSS variables. Status colors (`destructive`, `success`, `warning`, `info`, `highlight`) are fixed per light/dark mode and used as text/icons/badges, never large fills.

## Workspace & Component Judgment
- **Flat regions:** Workspace panels use theme surfaces separated by 1px borders — no decorative cards, shadows, or floating chrome in the dock.
- **Panel tools:** Use small ghost buttons (`xs` icon size, 24px), keep visible actions minimal, put secondary actions in overflow menus, and give every icon-only button an `aria-label` or `Tooltip` + `sr-only` text.
- **Files-only tree rule:** The Files sidebar is edge-to-edge 24px `SidebarMenu` rows with `rounded-none p-0` and 16px indent guides — no Files heading, toolbar, or footer.
- **No permanent PDF split:** PDF viewers open on demand and collapse cleanly when closed.
- **Primitives & composition:** Compose existing `@texfolia/ui` primitives (`FieldGroup`/`Field`, `InputGroup`, `Empty`, `Badge`, `Separator`, `AlertDialog`, `Dialog` with title) instead of styled `div`s. Navigating buttons use `render={<Link />}` with `nativeButton={false}`. Icons inside `Button` take `data-icon="inline-start"` or `"inline-end"` without sizing classes.
- **Stock primitives:** Never hand-edit `packages/ui/src/components/*`; update via `shadcn add <name> --overwrite`.
