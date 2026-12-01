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
- **Spelling**: your personal dictionary. See [Spelling](/spelling/).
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
  (**Alt+Shift+F**) uses them.
- **Main document**: the file Texfolia compiles. See
  [Compiling](/compiling/#main-document).
- **Compiler**: pdfLaTeX, XeLaTeX, or LuaLaTeX. See
  [Compiling](/compiling/#engines).
- **Spelling**: the project's spelling language, or **Off**.

Collaborators see formatting changes the next time they open the project.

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
