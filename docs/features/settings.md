# Settings

Settings opens as a dialog inside a project. Outside the editor, Settings opens
`/settings/preferences`. The settings sidebar lists Account, Preferences,
Connections, AI, Organizations, Billing, and Usage. Billing opens at `/settings/billing`
and accepts a selected plan or organization in the URL.

## User preferences

The editor dialog and the Preferences page share the Appearance, Editor,
Spelling, Keyboard shortcuts, and JSON sections. Appearance previews across the app. Font size,
line wrapping, keymap, compile on save, and shortcut changes take effect after
saving, without a reload.

Compile after saving is on by default. With it on, Save and Mod+S save sources
and then run a cached compile. With it off, they only save. Save without
compiling, Save & compile, and Clean build stay available either way.

Apply saves changes and keeps the form open. Save saves changes and returns to
the workspace or projects. Cancel discards changes and restores the committed
theme. Closing a dirty dialog with Escape, its close button, or the backdrop
opens a confirmation dialog. Leaving a dirty Preferences page does the same.
Apply in that prompt saves changes and keeps Settings open. Discard leaves
without saving. Keep editing returns to the draft. Browser reloads and tab
closure use the browser's unsaved-changes prompt on Preferences.

### Account storage

Preferences are saved to the account as two documents, like VS Code's:
`settings.json` (appearance, editor, compile, and the personal dictionary, as
flat keys such as `editor.fontSize`) and `keybindings.json` (shortcut
overrides keyed by action). Each holds only what differs from the defaults, and
may name a `$schema`.

- **Schemas.** `@texfolia/contracts/settings` defines both documents in Valibot.
  `packages/contracts/schemas/*.schema.json` are generated from them with
  `bun run --cwd packages/contracts schemas`; a test fails when they drift.
  They are not hosted yet. The product app also checks each chord with
  TanStack Hotkeys, which JSON Schema cannot express.
- **Live documents.** Each document is a Yjs text in the user's
  `AccountSettings` Durable Object (`apps/web/src/lib/settings/account-room.ts`,
  binding `ACCOUNT_SETTINGS`, keyed by user ID). It speaks the project rooms'
  multiplexed protocol at `/api/account/settings` and stores updates with the
  same chunked SQLite helpers. Every tab and device edits the same documents, so
  concurrent edits merge. The browser uses `CollaborationConnection` and
  `CollaborativeFile`, including their IndexedDB cache, through
  `holdAccountSettings`, which every provider on a page shares.
- **Postgres copy.** Two seconds after edits, and on save, the room copies each
  document to `user_settings` (one row per user, `jsonb` columns) if it is
  valid. An invalid document stays in the room, and Postgres keeps the last
  valid one. Account export includes it. A new room starts from this copy.
- **Reading.** Entries that fail validation are ignored and listed in the JSON
  view; valid entries still apply. The settings UI rewrites a document with the
  fewest edits, keeping `$schema`, and refuses while it has a syntax error.
- **Browser cache.** `texfolia.settings.v3:<userId>` caches the merged
  settings for the first paint, and `texfolia.appearance.v2:<userId>` keeps the
  appearance and its colors for the bootstrap script, so the theme never
  flashes. The account wins once its documents load. Share-link guests keep
  appearance only in the browser.

The JSON section edits both documents in CodeMirror with `y-codemirror.next`.
Its edits apply at once, without Apply.
The editor toolbar's Wrap lines control and the PDF viewer's match-theme control
continue to save immediately.

## Project formatting

The Project section of the dialog contains indentation, long-line wrapping, and maximum
line width. The `project` table stores `format_indent`, `format_wrap`, and
`format_width`. Existing and new projects start at 2 spaces, wrapping enabled,
and 80 columns. Old browser formatting preferences are not copied to projects.

`updateProjectFormatting` validates the request and calls `lockProject` with
write access in the update transaction. Personal owners, organization members,
and editor collaborators can save. Viewers can read the settings. The project
loader returns the committed formatting, which the editor uses for indentation
and Format document. Collaborators see changes when they reload the project.

Apply tries each changed storage owner in order: project formatting, project
spelling, main document, account preferences (settings.json and keybindings.json), then
appearance. A failed write does not block
the others. Successful writes remain committed, errors name the failed owner,
and the remaining draft can be retried. A failed Save never closes the form.
A settings.json with a syntax error blocks only account preferences. Project
settings remain available.

When committed preferences or project formatting change outside Settings,
untouched draft fields follow the new values. Fields edited in the draft keep
their values. An immediate toolbar Wrap change cannot erase an unapplied font
size edit.

## Main document

The Main document field under Project sets `project.main_file`, described in
[Editor workspace](editor-workspace.md#main-document). `updateProjectMainFile`
uses the same write-access check as the other project settings. The file store
holds the saved value, because the file tree also changes it, so the settings
draft is empty until the field changes.

## Spelling and grammar

The Spelling and grammar fields under Project set the project's language
(`en-US`, `en-GB`, `en-CA` or `off`) and whether grammar is checked. The
`project` table stores them in `spellcheck_language`, which defaults to `en-US`,
and `grammar_check`, which defaults to true. Values from before Harper (`fr`,
`de`, `es`) read as `off`. `updateProjectSpelling` saves both together and uses
the same write-access check as `updateProjectFormatting`.

The Spelling section edits the personal dictionary, stored as
`spelling.words` in settings.json. Changes there take effect
on Apply or Save. The editor's **Add to dictionary** saves immediately. See
[Spelling and grammar](editor-workspace.md#spelling-and-grammar).

## Keyboard shortcuts

`apps/web/src/lib/shortcuts/shortcuts.ts` declares every action with TanStack
Hotkeys (`@tanstack/react-hotkeys`, pinned while it is in beta) in
`defineAppHotkeys`, the single shortcut registry. It also owns validation of the
user's overrides and conflict checks, which use TanStack's `findConflicts`.
Components register an action with `useAppShortcut`, never with their own
`keydown` listener; `useShortcuts` returns the current bindings for menus,
Quick Open and the command palette. Defaults copy VS Code unless that would take
over an important browser or editor function. The recorder (`useHotkeyRecorder`) accepts one chord or
up to four chords. Enter finishes recording. Escape cancels
it. Clear leaves an action unassigned. Reset restores one action, and Reset all
restores every default.

| Action                       | Default                     | VS Code equivalent                   |
| ---------------------------- | --------------------------- | ------------------------------------ |
| Settings                     | Mod+,                       | Preferences: Open Settings           |
| Keyboard shortcuts           | Mod+K Mod+S                 | Preferences: Open Keyboard Shortcuts |
| Save                         | Mod+S                       | File: Save                           |
| Save without compiling       | Mod+K S                     | File: Save without Formatting        |
| Save & compile               | Mod+Shift+B                 | Tasks: Run Build Task                |
| Clean build                  | Unassigned                  | None                                 |
| Format document              | Alt+Shift+F                 | Format Document                      |
| Open Markdown or SVG preview | Mod+Shift+V                 | Markdown: Open Preview               |
| Next / previous editor tab   | Ctrl+PageDown / Ctrl+PageUp | View: Open Next / Previous Editor    |
| Toggle sidebar               | Mod+Alt+B                   | View: Toggle Secondary Side Bar      |
| Toggle panel                 | Mod+J                       | View: Toggle Panel Visibility        |
| Go to file                   | Mod+P                       | Go to File                           |
| Command palette              | Mod+Shift+P                 | Show All Commands                    |
| Search projects              | Mod+P                       | Go to File                           |
| Search in project            | Mod+Shift+F                 | Search: Find in Files                |
| Search in PDF                | Mod+F                       | Find (in the PDF preview)            |

Bold, Italic, Underline (Mod+B/I/U) and headings (Mod+Alt+0–6) keep the
standard rich-text bindings. New project keeps the N P sequence because the
browser reserves Mod+N.

An action can apply to one page: Search projects and New project to the dashboard,
and Go to file and Command palette to the workspace. Actions of different pages can
share a binding; `ShortcutScope` activates a page's actions. Only bindings that
differ from the defaults are stored, as TanStack `customHotkeys`: a chord string,
an array for a sequence, or `null` for an unassigned action. Other actions
follow new defaults.

Bindings conflict when they match or when one is the prefix of another
sequence. Mod is resolved for the current platform, so an explicit Control binding
conflicts with a Mod binding on Windows and Linux but not on macOS. Unassigned actions never conflict. Conflicts prevent Apply
and Save.

Hotkeys listen in the capture phase, before the editor's own key handlers, and
use the committed overrides. Sequences expire after one second. In inputs, editable content, and CodeMirror, only bindings whose first
chord uses Mod, Ctrl, Meta, or Alt run, so Mod+S and Mod+K S work while typing
but N P does not. The editor keeps Mod+/ for toggling comments. Browser and editor
defaults for clipboard actions, selection, undo, redo, search, and Tab indentation
remain fixed.

## Vim and Emacs keymaps

The Editor section's Keymap field chooses Default, Vim, or Emacs. It is stored as
`editor.keymap` in settings.json and defaults to Default. `@replit/codemirror-vim` and `@replit/codemirror-emacs` load
as separate chunks the first time someone chooses them. Open editors switch
when the preference is saved. If a chunk fails to load, the editor shows an
error and keeps the default keys.

`apps/web/src/lib/editor/keymaps/keymaps.ts` lists the Ctrl and Alt chords each
keymap binds. Inside an editor running Vim or Emacs, an app shortcut whose
first chord is on that list gives the key to the editor. For example, Ctrl+B is
Vim's page up rather than Bold, and Emacs's Ctrl+K kills the line instead of
starting Mod+K sequences. Save, Save & compile, Clean build, and Next and
Previous editor tab never yield, so Mod+S saves on Windows and Linux even though Emacs
binds Ctrl+S.
Outside the editor, every shortcut keeps its binding. On macOS, Mod is Command,
which neither keymap uses, so only explicit Ctrl and Alt bindings yield. The
Keyboard shortcuts section marks each action that yields to the chosen keymap.

Vim's `u` and Ctrl+R and Emacs's undo keys use the editor's history, which is the
shared Yjs undo manager in collaborative files. Vim ex commands such as `:w` are
not connected to app actions.

The Emacs package marks its key registration `/*@__PURE__*/`, so bundlers drop
it. The Vite plugin in `apps/web/scripts/vite-emacs-keymap.ts` removes those
annotations in builds and in dev prebundling. Check it when you upgrade the package.

## Account pages

Account saves profile name and image through Better Auth. Changing email uses
Better Auth's built-in flow: a confirmation link goes to the current address,
then a verification link to the new one.

Sign-in is a social provider (GitHub, GitLab, Google, or Microsoft) or an
emailed 6-digit code. Create an account opens the sign-up form on `/login`. It
collects a name first. Verifying the code creates the account when the address
is new. After a successful sign-in, the login page shows **Last used** on the
provider or email button that matches the `better-auth.last_used_login_method`
cookie. The page reads that cookie in the browser after mount.

Account also lists active sessions, which can be signed out,
and **Download my data** exports it; see [Account export](#account-export).
Account deletion requires a confirmation email. It is refused while the account is
the only owner of an organization, or while its Pro subscription would renew. The
second check asks Stripe, so a subscription set to cancel does not block deletion.
Both checks run when the email is requested and again when its link is followed.

Connections lists linked GitHub, GitLab, Google, and Microsoft accounts. GitHub
and GitLab distinguish sign-in links from the repository scopes needed for Git.
**Reconnect** repeats the provider's authorization, for access that was revoked
there. **Disconnect** deletes the account and its tokens, and needs a sign-in from
the last 24 hours. The last remaining sign-in method cannot be disconnected.

Organizations manages members, roles, teams, invitations, and the organization audit log. Owners and admins can browse the append-only audit log in **Settings → Organizations** (members without admin access cannot read it). It records organization renames, invitations (created, accepted, declined, canceled, and expired), member additions/removals/departures and role changes, team creation/updates/deletions and membership changes, organization billing events (plan starts, seat changes, cancellations, payment failures, and AI spend cap updates), and share-link and access changes on organization-owned projects. Secrets, access tokens, webhook secrets, and raw share tokens are never logged. See [Organizations](project-controls.md#organizations).

AI chooses the existing account-level preferred model for new conversations.
Usage (`/settings/usage`) provides interactive charts and tables across selectable UTC periods
(this month, last month, last 30 days, and last 90 days) for personal accounts and — for
organization owners and admins — each Team organization:

- **AI spend and cap**: daily and cumulative pre-tax spend (separating charged and reserved
  amounts) plotted against the monthly cap, a cap progress bar, inline cap editor, and
  breakdowns by model, project, and (for organizations) member.
- **Compilations**: daily succeeded vs failed compile counts and durable compile minutes
  (persisted on `project_job.duration_ms` so they survive timeline pruning), plus per-project totals.
- **Source storage**: current saved source bytes across accessible projects (or organization
  projects) with a per-project breakdown. Excludes deleted sources and compile artifacts, and does
  not estimate physical R2 usage.
- **Team seats**: for organization owners and admins, current paid seats and seat-count history.
- **Invoices and CSV export**: historical Stripe invoices showing subtotal, tax, total, and PDF
  links, a current-period estimated invoice section (linking to **Settings → Billing** and the
  Stripe Customer Portal when a preview is not available), and **Export CSV** (`/api/usage/export`)
  for the visible series.

All usage charts and caps are pre-tax; applicable tax is shown on invoices.
The model and cap save independently. Storage totals use binary units, and hovering shows the exact byte count.

## Account export

`GET /api/account/export` streams a ZIP:

| Path                 | Contents                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `account.json`       | Profile, connected accounts, sessions, organizations, AI settings and usage, project records, tags, comments |
| `ai-chats/<id>.json` | Each of the user's AI chats                                                                                  |
| `projects/<name>/…`  | Saved files of personal projects the user owns, including those in the trash                                 |
| `missing-files.txt`  | Present only when some files could not be read from storage                                                  |

It holds no credentials, OAuth tokens, or session tokens. Files of shared and
organization projects stay out. Chats in those projects keep only their text,
because tool calls and reasoning quote files. Unsaved edits are not included.

The account's records are read before the response starts. The rest is read while
the archive streams, over its own database connection, with one file in memory at
a time. Archives of more than 65,535 files or 4 GiB use ZIP64.

## Verification

`bun run --cwd apps/web test:settings` checks the project access gate, the account export, and Usage
queries against an isolated database named by `INTEGRATION_DATABASE_URL`.
`bun run --cwd apps/web test:editor-keymaps` checks Vim and Emacs in a browser:
switching without a reload, undo through Yjs, and shortcut yielding.
`bun run --cwd apps/web test:themes` checks drafts, theme preview, shortcut
recording, remapped editor actions, close guards, and responsive dialog layout.
The UI overhaul suite checks settings routes, Preferences navigation blocking,
billing plan links, and key sequences in the projects list.
