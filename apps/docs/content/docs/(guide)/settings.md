---
title: Settings
description: Preferences, project settings, your account, connections, and your data.
---

In a project, **Settings** (**Mod+,**) opens as a dialog. Elsewhere, it opens as
a page. The sidebar lists Account, Preferences, Connections, AI, Organizations,
Billing, and Usage.

Like VS Code's settings, the editor has two scopes:

- **User**: your preferences, saved to your account.
- **Project**: the open project's settings, saved in its
  [`texfolia.toml`](#texfoliatoml) and shared with everyone in it. Only shown in
  a project.

**Search settings** finds settings by name, description, or key, such as
`engine` or `[fmt] tabsize`, in every category of the scope. When the other
scope has matches, a link shows how many. Each setting you've changed has a mark
at its edge and a **Reset** button that returns it to the default.

## Saving changes

Project settings are written to `texfolia.toml` as soon as you change them.

Your preferences wait for one of these:

- **Apply** saves and keeps Settings open.
- **Save** saves and closes Settings.
- **Cancel** discards your changes.

Closing Settings with unsaved changes asks whether to apply them, discard them,
or keep editing. Theme changes preview as you browse; see [Themes](/themes/).

## Preferences

Preferences are saved to your account and follow you to every device and tab.
Changes made on one device show up on the others.

- **Appearance**: the theme, and whether PDFs match it. See [Themes](/themes/).
- **Editor**: font size, line wrapping, equation previews, the keymap (Default,
  Vim, or Emacs), lint delay, **Compile after saving**, which is on by default,
  and **Compile after editing stops**. With **Compile after saving** off,
  **Mod+S** only saves.
- **Spelling**: your personal dictionary. See [Spelling and grammar](/spelling/).
- **Keyboard shortcuts**: see [Keyboard shortcuts](/keyboard-shortcuts/).
- **JSON**: your preferences as two files, `settings.json` and
  `keybindings.json`, like VS Code's. Each lists only what you changed from the
  defaults. Edits there apply right away, without **Apply**. Entries Texfolia
  doesn't recognize are underlined and ignored.

## Project settings

Project settings apply to everyone in the project. Editors can change them, and
viewers can see them. They're all saved in the project's `texfolia.toml`, so
changing one in Settings edits the file, and editing the file changes what
Settings shows.

- **Compile**: the main document and the engine (pdfLaTeX, XeLaTeX, or
  LuaLaTeX). See [Compiling](/compiling/#main-document).
- **Formatting**: indentation (2 spaces by default), tabs or spaces, wrapping,
  the line length (80 columns by default), table alignment, and which
  environments are lists, verbatim, or unindented. **Format document**
  (**Alt+Shift+F**) uses them.
- **Spelling and grammar**: the project's language (English US, UK or Canada, or
  **Off**), and whether grammar is checked as well as spelling.
- **Linting**: every lint rule, each with its level: Error, Warning, Info, Hint,
  or Off.

Changes reach collaborators as they're made, like any edit to a file.

### texfolia.toml

`texfolia.toml` at the root of a project holds its settings. Settings creates it
the first time you change a project setting, and **Open texfolia.toml** at the
top of the project scope opens it in the editor. The same file configures
[`texfolia fmt`](/developers/packages/cli/) and `texfolia lint` on your computer
or in CI:

```toml
[compile]
main = "thesis.tex"
engine = "lualatex"

[fmt]
wraplen = 100
format-tables = true
no-indent-envs = ["proof"]

[spelling]
language = "en-GB"
```

Keys that aren't set use the defaults. Settings changes one key at a time and
leaves the rest of the file, comments included, as you wrote it. A value the
file can't hold, such as an indent width over 255, stays in the box with the
reason under it, and isn't saved until you correct it or press **Escape**. See
[`texfolia.toml`](/developers/packages/latex/#texfoliatoml) for every key, and
for [autocomplete in other editors](/developers/packages/latex/#autocomplete-and-checks-in-your-editor).

Projects made before `texfolia.toml` held their settings get the file, with the
settings they had, the first time an editor opens them.

The editor checks LaTeX files as you type, for mistakes such as an unclosed
environment, typographic slips such as `...` instead of `\dots`, and outdated
commands such as `$$`. Problems show in the editor and in **Problems**, and
most have a quick fix. When several do, **Fix all** applies every safe fix in
the file at once. **Settings → Project → Linting**, or `[lint.rules]` in the
file, turns rules off or changes how serious they are, for the editor and for
[`texfolia lint`](/developers/packages/cli/#lint-files):

```toml
[lint.rules]
nonbreaking-space = "off"
display-math-dollars = "error"
```

See [`@texfolia/lint`](/developers/packages/lint/#rules) for every rule, and
for `% texfolia-ignore` comments that suppress a problem on one line.

A `texfolia.toml` that isn't valid is ignored until it's fixed, so the defaults
apply. Its mistakes show in **Problems** and at the top of the project scope in
Settings, which can't change the file until then. The editor, `texfolia` and
its language server check the file the same way, so they report the same
mistakes. Edits to the file apply right away.

## Account

Change your name and profile picture. To change your email, confirm from your
current address, then verify the new one.

**Sessions** lists where you're signed in, and lets you sign out of each.

### Download your data

**Download my data** downloads a ZIP with:

- Your profile, connected accounts, sessions, organizations, AI settings and
  usage, project records, tags, and comments
- Each of your AI chats
- The saved files of personal projects you own, including ones in the trash

It never contains passwords or access tokens. Files of shared and organization
projects aren't included, and chats in those projects keep only their text.
Unsaved edits aren't included.

### Delete your account

Deleting your account needs confirmation by email. You can't delete it while
you're the only owner of an organization, or while your Pro subscription is set
to renew. Cancel the subscription first; deleting is allowed once it's set to
end.

## Connections

**Connections** lists your linked GitHub, GitLab, Google, and Microsoft
accounts. GitHub and GitLab show separately whether they can sign you in and
whether they can reach your repositories.

- **Reconnect** repeats the provider's authorization, for example after you
  revoked access there.
- **Disconnect** removes the account. It needs a sign-in from the last 24 hours,
  and you can't disconnect your last way to sign in.

## AI

Choose your default model for new chats, and your monthly AI spending cap. See
[AI usage](/billing/#ai-usage).

## Usage

**Usage** shows charts and tables for this month, last month, the last 30 days,
or the last 90 days:

- AI spend against your cap, by model, provider and project, with how many
  input tokens came from the provider's prompt cache. Savings are estimated
  from the model's current cache prices
- Compiles that succeeded and failed, and compile minutes
- Saved source storage, by project
- Invoices, with tax, and the current period's estimate

You can limit the AI figures to one provider. Open any row of the AI breakdown
to see its runs, one for each assistant reply: who ran it, the project and chat,
the model, tokens, cost and time. Select a member, project, chat, model or
provider in the table to filter by it, and expand a run to see each request it
made.

**Export CSV** downloads what's shown, on the usage page and on a list of runs.
Organization owners and admins can switch to the organization's usage, which
adds a breakdown by member, seat history, and the organization's
[AI controls](/billing/#ai-usage). They see the titles of shared chats.
Private chats show as "Private chat" unless the organization lets owners and
admins see their titles. Runs are kept for 90 days. All AI amounts are before tax. Tax appears
on invoices.
