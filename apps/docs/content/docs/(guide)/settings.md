---
title: Settings
description: Preferences, project settings, your account, connections, and your data.
---

In a project, **Settings** (**Mod+,**) opens as a dialog. Elsewhere, it opens as
a page. The sidebar lists Account, Preferences, Connections, AI, Organizations,
Billing, and Usage, and, inside a project, the project's own settings.

## Saving changes

- **Apply** saves and keeps Settings open.
- **Save** saves and closes Settings.
- **Cancel** discards your changes.

Closing Settings with unsaved changes asks whether to apply them, discard them,
or keep editing. Theme changes preview as you browse; see [Themes](/themes/).

## Preferences

Preferences are saved to your account and follow you to every device and tab.
Changes made on one device show up on the others.

- **Appearance**: the theme, and whether PDFs match it. See [Themes](/themes/).
- **Editor**: font size, line wrapping, the keymap (Default, Vim, or Emacs), and
  **Compile after saving**, which is on by default. With it off, **Mod+S** only
  saves.
- **Spelling**: your personal dictionary. See [Spelling and grammar](/spelling/).
- **Keyboard shortcuts**: see [Keyboard shortcuts](/keyboard-shortcuts/).
- **JSON**: your preferences as two files, `settings.json` and
  `keybindings.json`, like VS Code's. Each lists only what you changed from the
  defaults. Edits there apply right away, without **Apply**. Entries Texfolia
  doesn't recognize are underlined and ignored.

## Project settings

Project settings apply to everyone in the project. Editors can change them, and
viewers can see them.

- **Formatting**: indentation (2 spaces by default), whether to wrap long lines,
  and the maximum line width (80 columns by default). **Format document**
  (**Alt+Shift+F**) uses them. A `texfolia.toml` file at the project's root
  overrides them and sets more formatting options; see
  [texfolia.toml](#texfoliatoml).
- **Main document**: the file Texfolia compiles. See
  [Compiling](/compiling/#main-document).
- **Compiler**: pdfLaTeX, XeLaTeX, or LuaLaTeX. See
  [Compiling](/compiling/#engines).
- **Spelling and grammar**: the project's language (English US, UK or Canada, or
  **Off**), and whether grammar is checked as well as spelling.

Collaborators see formatting changes the next time they open the project.

### texfolia.toml

Add a file named `texfolia.toml` at the root of a project to configure
formatting and checking in the file, so it also applies to
[`texfolia fmt`](/developers/packages/cli/) and `texfolia lint` on your
computer or in CI:

```toml
[fmt]
wraplen = 100
format-tables = true
no-indent-envs = ["proof"]
```

Each key in `[fmt]` overrides the matching project setting: `tabsize` the
indentation, `wrap` the wrapping, and `wraplen` the line width. Keys that
aren't set keep the project settings. **Format document** indents with spaces
unless the file sets `tabchar = "tab"`. See
[`[fmt]`](/developers/packages/latex/#fmt) for every key.

The editor checks LaTeX files as you type, for mistakes such as an unclosed
environment, typographic slips such as `...` instead of `\dots`, and outdated
commands such as `$$`. Problems show in the editor and in **Problems**, and
most have a quick fix. When several do, **Fix all** applies every safe fix in
the file at once. `[lint.rules]` turns rules off or changes how serious
they are, for the editor and for
[`texfolia lint`](/developers/packages/cli/#lint-files):

```toml
[lint.rules]
nonbreaking-space = "off"
display-math-dollars = "error"
```

See [`@texfolia/lint`](/developers/packages/lint/#rules) for every rule, and
for `% texfolia-ignore` comments that suppress a problem on one line.

A `texfolia.toml` that isn't valid is ignored, and its mistakes show in
**Problems**. Edits to the file apply right away.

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

- AI spend against your cap, by model and project
- Compiles that succeeded and failed, and compile minutes
- Saved source storage, by project
- Invoices, with tax, and the current period's estimate

**Export CSV** downloads what's shown. Organization owners and admins can switch
to the organization's usage, which adds a breakdown by member and seat history.
All AI amounts are before tax. Tax appears on invoices.
