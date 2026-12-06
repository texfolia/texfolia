---
name: Texfolia web
description: Zed-style agentic LaTeX workspace on shadcn base-rhea, themed by the user's editor theme; a product-led marketing site in Inter, on a black-and-white palette with a subtle, rare indigo brand accent, using the same primitives.
colors:
  background: "var(--background)"
  foreground: "var(--foreground)"
  primary: "var(--primary)"
  primary-foreground: "var(--primary-foreground)"
  brand: "var(--brand)"
  brand-foreground: "var(--brand-foreground)"
  secondary: "var(--secondary)"
  secondary-foreground: "var(--secondary-foreground)"
  muted: "var(--muted)"
  muted-foreground: "var(--muted-foreground)"
  accent: "var(--accent)"
  accent-foreground: "var(--accent-foreground)"
  destructive: "var(--destructive)"
  success: "var(--success)"
  warning: "var(--warning)"
  info: "var(--info)"
  highlight: "var(--highlight)"
  border: "var(--border)"
  input: "var(--input)"
  input-foreground: "var(--input-foreground)"
  input-placeholder: "var(--input-placeholder)"
  ring: "var(--ring)"
  card: "var(--card)"
  card-foreground: "var(--card-foreground)"
  popover: "var(--popover)"
  popover-foreground: "var(--popover-foreground)"
  overlay: "var(--overlay)"
  selection: "var(--selection)"
  selection-foreground: "var(--selection-foreground)"
  sidebar: "var(--sidebar)"
  sidebar-foreground: "var(--sidebar-foreground)"
  sidebar-accent: "var(--sidebar-accent)"
  sidebar-accent-foreground: "var(--sidebar-accent-foreground)"
  sidebar-border: "var(--sidebar-border)"
  sidebar-ring: "var(--sidebar-ring)"
  panel-background: "var(--panel-background)"
  activity-background: "var(--activity-background)"
  activity-foreground: "var(--activity-foreground)"
  status-background: "var(--status-background)"
  status-foreground: "var(--status-foreground)"
  tab-header: "var(--tab-header)"
  tab-active-background: "var(--tab-active-background)"
  tab-active-foreground: "var(--tab-active-foreground)"
  tab-inactive-background: "var(--tab-inactive-background)"
  tab-inactive-foreground: "var(--tab-inactive-foreground)"
  tab-border: "var(--tab-border)"
  pdf-surround: "var(--pdf-surround)"
  pdf-original-surround: "var(--pdf-original-surround)"
  pdf-original-background: "var(--pdf-original-background)"
  pdf-original-foreground: "var(--pdf-original-foreground)"
  pdf-mark: "var(--pdf-mark)"
  pdf-mark-current: "var(--pdf-mark-current)"
typography:
  body:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "0.875rem"
    lineHeight: "1.25rem"
  label:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "0.75rem"
    lineHeight: "1rem"
    fontWeight: 500
  tab:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "13px"
  file-row:
    fontFamily: '"Inter Variable", sans-serif'
    fontSize: "0.75rem"
    lineHeight: "1rem"
    fontWeight: 400
  code:
    fontFamily: "var(--font-mono)"
  display:
    fontFamily: '"Inter Variable", sans-serif'
    fontWeight: 500
    letterSpacing: "-0.028em to -0.032em"
    note: "Landing page hero and section headings only."
rounded:
  base: "0.625rem"
  sm: "calc(var(--radius) * 0.6)"
  md: "calc(var(--radius) * 0.8)"
  lg: "var(--radius)"
  xl: "calc(var(--radius) * 1.4)"
  file-row: "0px"
spacing:
  none: "0px"
  xs: "0.25rem"
  sm: "0.5rem"
  control-x: "0.625rem"
  md: "1rem"
  tree-level: "16px"
elevation:
  ring: "Nova ring-1 ring-foreground/10 on cards and dialogs"
  menu: "shadow-md"
  backdrop: "bg-black/30 + backdrop-blur-sm, as shipped by the primitive"
  dialog: "shadow-lg / shadow-xl as shipped by the primitive"
motion:
  ease-out: "cubic-bezier(0.23, 1, 0.32, 1)"
  ease-in-out: "cubic-bezier(0.77, 0, 0.175, 1)"
  ease-drawer: "cubic-bezier(0.32, 0.72, 0, 1)"
  overlay: "100ms"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.lg}"
    height: "2rem"
    padding: "0 0.625rem"
  button-ghost-xs:
    backgroundColor: "transparent"
    textColor: "inherit"
    rounded: "min(var(--radius-md), 10px)"
    height: "1.5rem"
    padding: "0 0.5rem"
  button-outline:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    height: "2rem"
    padding: "0 0.625rem"
  input:
    backgroundColor: "transparent"
    textColor: "inherit"
    rounded: "{rounded.lg}"
    height: "2rem"
    padding: "0.25rem 0.625rem"
    focus: "border-ring + ring-3 ring-ring/50"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-foreground}"
    rounded: "{rounded.xl}"
    padding: "1rem 0"
  file-row:
    backgroundColor: "transparent"
    textColor: "{colors.sidebar-foreground}"
    typography: "{typography.file-row}"
    rounded: "{rounded.file-row}"
    height: "24px"
    padding: "0"
  file-row-active:
    backgroundColor: "{colors.sidebar-accent}"
    textColor: "{colors.sidebar-accent-foreground}"
    rounded: "{rounded.file-row}"
    height: "24px"
  dock-tab-active:
    backgroundColor: "{colors.tab-active-background}"
    textColor: "{colors.tab-active-foreground}"
    typography: "{typography.tab}"
    height: "35px"
---

# Design System: Texfolia web

## Overview

**Creative North Star: "Zed agentic workspace"**

`apps/web` has two kinds of surface, and both use the same shadcn primitives:

| Surface  | Routes                                                                                                           | Appearance                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **App**  | `/project/*`, `/projects`, `/settings/*`, `/accept-invitation/*`                                                 | The user's selected editor theme (see Theme Authority).     |
| **Site** | `/`, `/templates/*`, `/pricing`, `/brand`, `/skills`, `/open-source`, `/privacy`, `/terms`, `/login`, `/share/*` | The `src/styles.css` palette: neutral, indigo brand accent. |

`isAppPath` in `src/lib/theme/theme-bootstrap.ts` decides which surface a route belongs to. The editor comes first: it is a dense workspace for LaTeX sources, agents and compiled output. Zed supplies the workspace arrangement, and shadcn Nova supplies the controls and their rounded shapes. The dashboard and settings pages are quieter versions of the same app chrome. Inter is the face for content and headings everywhere. Noto Serif appears only in the landing page's hero and section headings. The default palette is black and white (shadcn neutral) with a subtle, rarely used indigo `brand` accent. It applies on the site and wherever no theme is applied, and a selected theme overrides it, `primary` and `brand` included.

**Key characteristics:**

- A central dock with independently resizable working sidebars.
- Small ghost tools, with secondary actions in menus.
- Theme-driven surfaces, text, selection and focus on every app route.
- An edge-to-edge file tree, the one scoped exception to rounded Nova.
- Inter throughout, including the landing page's display headings.

**Component authority.** `components.json`: `base-rhea` style (Luma's soft, rounded geometry at product density), Base UI primitives (use `render`, not `asChild`), neutral base color, CSS variables, Tabler icons (`@tabler/icons-react`), and `@texfolia/ui/components/*` imports. The primitives live in the private `@texfolia/ui` package (`packages/ui`); the app and the package each have a `components.json`, so `shadcn add` run in `apps/web` puts primitives in the package. **The primitives are stock.** Every file in `packages/ui/src/components` is exactly what `shadcn add` writes (apart from `bun fmt`), so upstream updates apply cleanly with `add <component> --overwrite`. Change their look through tokens, variants and composition, or `className` at the call site, never by editing the file. Lint rules the upstream code breaks are off for that folder in `.oxlintrc.json`. The repo's shadcn skill (`.agents/skills/shadcn`) is the reference for component usage, and its critical rules are adopted below.

## Colors

### The Theme Authority Rule

App routes take every color from semantic CSS variables. `resolveTheme` in `src/lib/editor/themes/themes.ts` derives them from the curated UIW CodeMirror theme catalog. `src/providers/theme-provider.tsx` applies them to the document root, and `src/lib/theme/theme-bootstrap.ts` applies the cached theme before paint so the theme never flashes. The values in `src/styles.css` are the site palette and the fallback for app routes, not a second editor palette. Frontmatter colors stay live variable references on purpose.

How `resolveTheme` derives the workspace from each theme's `background` (bg) and `foreground` (fg):

| Role                                                                                                           | Derivation                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `background`, `panel-background`, active tab                                                                   | bg                                                                                                                                                   |
| `foreground` and every `*-foreground`                                                                          | fg                                                                                                                                                   |
| `card`, `popover`, `secondary`, `muted`, `sidebar`, `input`, `activity`, `status`, inactive tabs, `tab-header` | fg mixed 4% into bg (the "surface")                                                                                                                  |
| `accent`, `sidebar-accent`                                                                                     | fg 12%                                                                                                                                               |
| `border`, `sidebar-border`, `tab-border`                                                                       | the theme's gutter border, otherwise fg 18%                                                                                                          |
| `muted-foreground`, inactive tab text                                                                          | fg 72%                                                                                                                                               |
| `input-placeholder`                                                                                            | fg 65%                                                                                                                                               |
| `primary` / `primary-foreground`                                                                               | The theme's own primary color if the theme defines one, otherwise fg / bg. No catalog theme defines one today, so primary is the theme's text color. |
| `ring`, `sidebar-ring`                                                                                         | the theme caret, otherwise fg                                                                                                                        |
| `brand` / `brand-foreground`                                                                                   | the theme caret if it reaches 4.5:1 on bg, otherwise fg / bg                                                                                         |
| `selection`                                                                                                    | the theme selection, otherwise accent                                                                                                                |
| `pdf-surround`                                                                                                 | fg 9%                                                                                                                                                |

### Fixed colors

The curated themes define only background, foreground, caret, selection, line-highlight and gutter colors. None of them has a consistent error, warning or success color, so these roles are **fixed** and chosen by light or dark mode:

| Role          | Light             | Dark      | Use                                          |
| ------------- | ----------------- | --------- | -------------------------------------------- |
| `destructive` | `#b42318`         | `#f48771` | Destructive actions, errors, invalid fields. |
| `success`     | `#1a7f37`         | `#3fb950` | Successful compile, passing checks.          |
| `warning`     | `#9a6700`         | `#d29922` | LaTeX warnings, soft limits.                 |
| `info`        | `#0969da`         | `#58a6ff` | Neutral notices.                             |
| `highlight`   | `#f59e0b`         | `#f59e0b` | Commented text, shown behind the text.       |
| `overlay`     | `rgba(0,0,0,0.1)` | same      | Unused since the primitives went stock.      |

Compiled PDF pages stay white whatever the theme: `pdf-original-surround`, `pdf-original-background`, `pdf-original-foreground`, `pdf-mark` and `pdf-mark-current` are fixed so search marks read on paper.

Move a role to theme derivation only when every catalog theme can supply it. Until then, keep it fixed.

### Usage

- **Primary** marks the one explicit action in a dialog or form. In the default palette it's neutral: near-black with white text in light mode, white with near-black text in dark mode and on dark site bands. Buttons are never indigo.
- **Black and white first.** Hierarchy comes from ink weight, size, `muted-foreground` and hairlines, not color. A page with no indigo on it is correct.
- **Brand** (indigo) is subtle and rare. It's a new token, not shadcn's `accent`, which stays the neutral hover wash.
  - **Budget:** at most one brand use per view. Typical uses are one eyebrow label above a landing-page section, one emphasized word in the hero, a small focus or "new" dot, or the single color of an illustration or diagram.
  - **Subtle:** use it as text or a thin stroke, never as a fill. For a tint, keep it at 10% or less (`bg-brand/10`).
  - **The landing hero** on `/` has no photo or painted art. Its visual is the product: an example project drawn in the app's own chrome. The agent's edited line is the hero's one brand use.
  - **Not for routine UI:** links are `foreground` with an underline, not indigo. Nav, active tabs, buttons, cards, badges and backgrounds stay neutral.
- **Default palette:** `src/styles.css` (neutral, indigo brand) covers the site routes, plus app routes before a theme is applied. Light mode uses the shadcn indigo theme's primary (8.1:1 on the background). Dark mode uses indigo-400 (6.3:1), because that theme's dark primary is only 2:1 as text. On themed routes, `brand` comes from the theme's caret color when it reaches 4.5:1 on the background, otherwise fg (Solarized's carets are too faint). Don't hard-code indigo anywhere a theme should be able to override it.
- **Accent** shows hover, selection and pressed state in the workspace. Sidebar rows use the `sidebar-accent` roles.
- **Status** colors appear as text, icons, `Badge` variants or `Alert` variants, never as large fills.
- Use semantic classes only (`bg-muted`, `text-muted-foreground`). Never use Tailwind palette classes (`text-emerald-600`), raw hex in a `className`, or manual `dark:` color overrides.

## Typography

| Role     | Face                           | Size / weight                                 | Where                                                                             |
| -------- | ------------------------------ | --------------------------------------------- | --------------------------------------------------------------------------------- |
| body     | Inter Variable                 | 14px / 20px                                   | Controls, dialogs, settings                                                       |
| label    | Inter Variable                 | 12px / 16px, 500                              | Panel headings, status bar                                                        |
| tab      | Inter Variable                 | 13px                                          | Dockview tabs                                                                     |
| file-row | Inter Variable                 | 12px / 16px, 400 (500 when active)            | Files tree                                                                        |
| code     | `--font-mono` (Tailwind stack) | Set by editor preferences                     | CodeMirror, inline code                                                           |
| heading  | Inter Variable                 | 500–600, `tracking-tight`                     | All app headings, site page headings (pricing, policy, settings), header wordmark |
| display  | Inter Variable                 | 500, `-0.028em` to `-0.032em`, `text-balance` | Landing page (`/`) only: the hero headline and section headings                   |

- **Loading.** Both faces come from Fontsource variable packages (`@fontsource-variable/inter`, `@fontsource-variable/noto-serif`). Inter is the shadcn `rhea` preset's face.
  - `src/routes/__root.tsx` preloads only Inter's Latin optical-size file (`inter-latin-opsz-normal.woff2`, weight and optical-size axes). With `font-optical-sizing: auto`, large headings get Inter's Display cut and small UI text gets the Text cut.
  - Noto Serif is linked, not preloaded, from the landing route only. It sets the PDF preview inside the hero scene, so the editor never downloads it.
  - Import only Inter's `opsz.css` entry, not the standard files.
  - Generate metric-matched fallbacks (Arial for Inter, Georgia for Noto Serif) with the `fontaine` Vite plugin, so swapping fonts doesn't shift the layout. Fontaine doesn't rewrite CSS variables, so the `--font-*` stacks in `src/styles.css` name the `"Inter Variable fallback"` faces themselves, and the plugin runs before Tailwind so it can read the Fontsource imports.
- `--font-sans` and `--font-heading` are both Inter, so `CardTitle`, `DialogTitle` and `SheetTitle` use it.
- The editor has no display face. Serif type in the app is limited to LaTeX output previews and the symbol palette.
- Preview tab titles are italic; pinned titles are upright.
- Rich text (the visual LaTeX editor, the scratchpad and the agent prompt) uses the `rich-text` utility in `src/styles.css`. Change prose styles there, not per editor.

## Layout

### Editor

From left to right: separate chat history, Agents, central Dockview, and one right sidebar. Chat history starts hidden and opens from the bottom-left status button (hidden on plans without assistant access). On first open, Agents starts visible on wide screens (`>= 1280px`) when the user's plan includes it, and closed for Free plans or narrower viewports; opening it on a Free plan shows a compact, headerless `Empty` upsell. A top-left project switcher (`Popover` + `Command`) sits beside the File, Edit, Insert and View menus above the workspace alongside Compile, PDF and notifications actions, and the status bar sits below it.

The right sidebar switches among Files, Outline, Search, Git, Comments and Collaboration, using the bottom-right status icons or the View menu. It is one region, not parallel panels or an added activity rail. Git actions remain in the Git view.

Problems, Logs and Terminal share one bottom panel below the dock. It starts closed and opens only when the user asks for it: from the status bar, the View menu or its shortcut.

| Region          | Default | Bounds    |
| --------------- | ------- | --------- |
| Chat history    | 240px   | 240–600px |
| Agents          | 320px   | 240–600px |
| Right sidebar   | 288px   | 240–600px |
| Bottom panel    | 240px   | 120–640px |
| Menu header     | 40px    | fixed     |
| Sidebar headers | 36px    | fixed     |
| Dock tabs       | 35px    | fixed     |
| Status bar      | 32px    | fixed     |

Source authority: `src/lib/workspace/workspace-layout.ts` and `src/routes/project/$projectId/-components/project-workspace.tsx`.

Below the medium breakpoint (48rem), sidebars start closed and opening one closes the others. Sidebars overlay the dock and are capped at 85% of its width. Below 1280px, Agents starts closed so the dock keeps room for source and PDF. Layout preferences are scoped to each user and project.

**The Files Only Rule.** Files contains only the folder and file tree. It has no Files heading, toolbar, export footer, outer padding or row margins. Rows are 24px high. Indentation shows hierarchy in 16px steps with 1px vertical indent guides (`sidebar-border`). The project root stays open without a collapse chevron; nested folders toggle on open/closed folder icons without redundant chevrons, and `out` starts collapsed.

### Dashboard and settings

`/projects` composes `Table`, `Item`, `Empty` and `Card`. `/settings/*` (`settings-layout.tsx`) puts a `SettingsSidebar` of navigation links beside pages built from `Item` rows and `Field` forms. Content uses one centered column. Neither page uses dock chrome.

### Site

Pages use a centered column up to `max-w-7xl` with generous vertical rhythm. Site headings are Inter; the landing page sets its display headings larger and tighter. Policy pages use `src/routes/-components/policy-layout.tsx`.

The site header is sticky and solid on every page, with a bottom border. The landing page shares the header's `max-w-7xl` column, so the wordmark, headings and scenes start on one left edge (the Linear model). Order: hero (headline, one-line summary, actions, then `editor-scene.tsx`), a two-tone statement paragraph, three chapters, plans and a closing call to action. Each chapter is a two-tone heading beside a short description, a large scene from `chapter-scenes.tsx`, and a hairline-divided row of three details. Scenes are DOM drawings of an example project built from `scene-kit.tsx` (`Stage`, `Panel`, `Code`…): one `role="img"` with a written description, real-scale panels, a raised panel overlapping the back one, and a bottom fade into the page. The hero scene has the page's one motion moment, where the agent's fix lands. No cards or boxed diagrams as page structure.

## Elevation & Depth

- Workspace regions are flat: theme surfaces separated by 1px borders. The dock gets no decorative cards, shadows or floating chrome.
- Cards and dialogs keep Nova's subtle `ring-foreground/10` ring.
- Menus, popovers and context menus keep the primitive's `shadow-md`. Dialogs and sheets keep their shipped shadow.
- Dialogs, alert dialogs and sheets dim the page with the stock `bg-black/30` and `backdrop-blur-sm`.
- On the site, `shadow-sm` is used only for "paper" PDF mockups.

## Shapes

The base radius (`--radius: 0.625rem`) and the multipliers in `@texfolia/ui/globals.css` are authoritative. Rhea sets the scale:

| Class                                   | Value | Used by                                            |
| --------------------------------------- | ----- | -------------------------------------------------- |
| `rounded-xl`                            | 14px  | Menu items, small tools, landing scene sub-panels  |
| `rounded-2xl`                           | 18px  | Buttons, inputs, tabs, menus, landing scene panels |
| `rounded-3xl`                           | 22px  | Popovers                                           |
| `rounded-[min(var(--radius-4xl),24px)]` | 24px  | Cards, dialogs                                     |
| `rounded-full`                          | pill  | Avatars, switches, dot indicators                  |

Rich-text and prose snippets (inline code, `kbd`, mentions) use small fixed radii (0.2–0.375rem) in `src/styles.css`. Don't add values beyond those.

**The Scoped Tree Rule.** Only Files tree rows lose rounding and padding. Keep the existing `SidebarMenu`, `SidebarMenuItem` and `SidebarMenuButton` primitives, with scoped `rounded-none p-0` overrides and the explicit row height. Rhea rounding stays everywhere else, including file-action dialogs and context menus.

## Focus & States

- **Focus** is the Nova ring on every control: `focus-visible:border-ring` with `ring-3 ring-ring/50`, and `ring-destructive/20` (40% in dark) when invalid. On app routes, `ring` follows the theme caret.
- Links and the site wordmark use `outline-2 outline-offset-4`.
- Hover and pressed states use `accent`. Disabled controls use opacity, never a different color.
- Validation goes through `data-invalid` on `Field` and `aria-invalid` on the control.
- Sidebar switches in the status bar show a visible pressed state and have accessible names.

## Motion

`packages/ui/src/styles/motion.css` defines the easings: `ease-out` for anything that enters, leaves or responds to a press; `ease-in-out` for movement on screen; and `ease-drawer` for sheets.

- Dialogs and menus use the existing short fade and zoom (100ms). Larger surfaces stay at or under 300ms.
- With reduced motion, fades and color changes remain and anything that moves or resizes is dropped. Loops such as spinners are declared with `motion-safe:`.
- Don't animate layout inside the dock or the file tree.

## Iconography

- Use Tabler (`@tabler/icons-react`) only, and pass icons as components (`icon={IconFile}`), not string keys.
- Icons inside `Button` take `data-icon="inline-start"` or `"inline-end"` and no sizing classes, because components size their own icons.
- Icon-only buttons need an accessible name (`aria-label` or a `Tooltip` paired with `sr-only` text).

## Components

Use an existing primitive before writing markup. Compose before customizing. Use built-in variants before adding classes. Use `className` for layout, never to recolor a primitive or change its type.

### Buttons

Panel tools use small ghost buttons, usually the extra-small icon size (24px). Keep the visible set small and put secondary actions in overflow menus. Explicit dialog actions use the primary or outline variant. `Button` has no `isLoading` prop: a busy button gets `disabled` and a spinner icon with `data-icon`. A `Button` that navigates renders a link through `render={<Link />}` with `nativeButton={false}`.

### Forms

Lay out forms with `FieldGroup` and `Field` (`FieldLabel`, `FieldDescription`, `FieldError`). Group checkboxes and radios with `FieldSet` and `FieldLegend`. A control with an inline button or icon uses `InputGroup` with `InputGroupInput` or `InputGroupTextarea` and an `InputGroupAddon`. Use `ToggleGroup` for 2–7 options. All controls share the 32px default height. Change control heights together if you change them at all.

### Containers and feedback

- Cards use the full composition: `CardHeader`, `CardTitle`, `CardDescription`, `CardContent` and `CardFooter`. Cards never wrap dock panels.
- Empty states use `Empty`. Dividers use `Separator`. Status labels and counts use `Badge`, and busy states use `Spinner`. Callouts use `Alert` and loading placeholders use `Skeleton`. `Alert`, `Skeleton`, `Select` and `Switch` aren't installed because nothing needs them yet: add each with `bunx --bun shadcn@latest add <name>` when it's first needed instead of building a styled `div`. Plain dropdowns use the installed `NativeSelect`.
- Toasts use `toast` from `@texfolia/ui/components/toast` (Base UI), not `sonner`. Transient workspace, compile, editor and file-action errors appear as toasts rather than banners above the dock or modal error dialogs.
- Keyboard shortcut hints always adapt to the platform: `⌘` on macOS and `Ctrl` on Windows/Linux (`bindingLabel` + `isMac`). Never write `Cmd/Ctrl` or `⌘/Ctrl`.
- `Dialog`, `Sheet` and `AlertDialog` always have a title (`sr-only` when hidden). Confirm destructive or dirty-state exits with `AlertDialog`.

### Navigation

File, Edit and View use the existing `Menubar`. Sidebar switches live in the bottom-right status area. File operations open through the File menu and the applicable context menus; the Files view itself stays the tree alone. The workspace palette (`workspace-palette.tsx`) is a `CommandDialog`: `CommandInput`, `CommandList`, `CommandEmpty` and grouped `CommandItem`s, keeping its own fuzzy ranking. Menu items always sit inside their group (`DropdownMenuGroup`, `CommandGroup`, `SelectGroup`).

### File tree

`src/routes/project/$projectId/-components/project-file-tree.tsx` composes Nova `SidebarMenu` primitives. Vertical indent guide lines (`sidebar-border`), open/closed folder icons (without redundant chevrons), non-collapsible project root, type icons, truncation, selection, hover, focus and disabled states stay available. Generated files appear read-only under an `out` folder that starts collapsed. Keep permission-aware context actions and the existing dialogs.

### Dock tabs and PDF

Source files and generated files share preview and pin semantics. A single click opens an italic preview, and the next preview replaces it. Double-clicking, editing a source or choosing **Keep open** pins the tab. PDF viewers open on demand in a right split beside the source (and follow a compile on non-phone screens unless closed), collapsing cleanly when closed. There is no permanent PDF split or empty PDF panel. Problems lives in the bottom panel, not the dock.

### Settings dialog

Settings opens as a dialog with a dimmed backdrop, a sidebar and outlined settings items. The sidebar lists user preferences and project settings, and `/settings/preferences` shares the same user controls. On short screens the sections scroll while the footer actions stay visible. The theme list previews on hover and keyboard focus. **Apply** commits the draft and keeps Settings open; **Save** commits and closes; **Cancel** discards. Closing with a dirty draft asks for confirmation. Project settings (main document, formatting, spelling) are shared on the server. User preferences and shortcuts stay local to each account in this browser.

### Agent chat

Conversations compose the chat primitives in `@texfolia/ui`: `MessageScroller` owns scrolling, streaming follow and jump-to-latest; `Message` is each row; `Trace` with `TraceLine` shows reasoning, tool calls and sources (`reasoning.tsx`, `tool.tsx` and `sources.tsx` in the assistant route's `-components/assistant/`); `PromptInput` there is the composer. Don't hand-roll bubble `div`s, scroll hooks or collapsibles for assistant activity. Proposed edits are change cards inside the message, not toasts.

### Rich text

The Tiptap visual editor, the scratchpad and the agent prompt share the `rich-text` utility. They inherit theme colors and the body type size, and they add no card or border inside the dock.

The functional reference is [Editor workspace](../../docs/features/editor-workspace.md).

## Do's and Don'ts

### Do:

- **Do** bind every app color to the semantic theme variables, and keep status colors in their fixed roles.
- **Do** keep chat history separate from Agents and hidden by default.
- **Do** use one right sidebar switched by the bottom-right icons.
- **Do** keep Files edge-to-edge with 24px Nova SidebarMenu rows and hierarchy indentation only.
- **Do** reuse the existing File menu, context menu and dialog flows for file operations.
- **Do** keep Rhea rounding outside the scoped file tree.
- **Do** use `flex` with `gap-*` for spacing, `size-*` for square sizes, `truncate` for ellipsis, and `cn()` for conditional classes.
- **Do** use `FieldGroup`/`Field`, `Empty`, `Alert`, `Skeleton`, `Badge` and `Separator` instead of styled `div`s.
- **Do** put `data-icon` on icons in buttons and leave them unsized.

### Don't:

- **Don't** add a Files heading, toolbar, export footer, outer padding or rounded file rows.
- **Don't** add a permanent PDF split or open an empty PDF viewer.
- **Don't** replace the selected theme with fixed editor colors or a new palette.
- **Don't** crowd panel headers with secondary action buttons.
- **Don't** use `space-x-*` or `space-y-*`.
- **Don't** write manual `dark:` color overrides or Tailwind palette colors. The exception is third-party variables that ship their own light and dark pair, such as Shiki's `--shiki-dark`.
- **Don't** set `z-index` on overlays, or override a primitive's colors or type through `className`.
- **Don't** use serif display type on the site or in app chrome, or `primary` as decoration. Serif is for LaTeX output previews and the symbol palette.

## Iteration Guide

1. Find the role first: an existing semantic variable, then an existing variant, then a new variant. Add a new token only when a role is missing, and add it to `resolveTheme`, the fallback and `@theme inline` (`packages/ui/src/styles/globals.css` for tokens the primitives use, `styles.css` for app-only ones) and this frontmatter together.
2. Check new UI against at least one light and one dark catalog theme, because app colors come from the theme, not from `styles.css`.
3. Before adding or updating a primitive, run `bunx --bun shadcn@latest docs <component>`. Install and update primitives only with `bunx --bun shadcn@latest add <component> --overwrite` in `packages/ui`, then `bun fmt`. Don't hand-edit `packages/ui/src/components`.
4. Landing page motion uses the `motion` package (`motion/react`), not keyframes or utilities in `styles.css`. Animate opacity, transform or filter only, and show the finished state under reduced motion.
5. Update this file in the same change as any change to layout sizes, radii, tokens or a rule above.

## Known Gaps

These are accepted deviations, kept by choice. New code must not add more of them.

- **Status colors** (`destructive`, `success`, `warning`, `info`, `highlight`) are fixed per mode because the theme catalog has no consistent source for them. Revisit this if the catalog gains semantic colors.
- **No design system page.** Contrast across catalog themes, especially `muted-foreground` (fg 72%) on `muted`, has not been checked systematically.
