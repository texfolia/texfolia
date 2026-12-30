---
title: Keyboard shortcuts
description: Default shortcuts, changing them, and Vim and Emacs keymaps.
---

**Mod** is **Cmd** on macOS and **Ctrl** everywhere else. Defaults follow VS
Code where that doesn't take over an important browser or editor key.

## Defaults

| Action                       | Default                         |
| ---------------------------- | ------------------------------- |
| Settings                     | Mod+,                           |
| Keyboard shortcuts           | Mod+K Mod+S                     |
| Save                         | Mod+S                           |
| Save without compiling       | Mod+K S                         |
| Save & compile               | Mod+Shift+B                     |
| Clean build                  | Unassigned                      |
| Format document              | Alt+Shift+F                     |
| Open Markdown or SVG preview | Mod+Shift+V                     |
| Next / previous editor tab   | Ctrl+PageDown / Ctrl+PageUp     |
| Toggle sidebar               | Mod+Alt+B                       |
| Toggle panel                 | Mod+J                           |
| New file                     | Mod+Alt+N                       |
| New folder                   | Mod+Alt+Shift+N                 |
| Open file                    | Mod+P                           |
| Split right / left           | Mod+\\ / Mod+Alt+\\             |
| Split up / down              | Mod+Alt+Shift+\\ / Mod+Shift+\\ |
| Command palette              | Mod+K                           |
| Search projects (Projects)   | Mod+P                           |
| New project (Projects)       | N P                             |
| Search in project            | Mod+Shift+F                     |
| Search in PDF (PDF preview)  | Mod+F                           |
| Zoom a PDF in / out / fit    | Mod+= / Mod+- / Mod+0           |
| Ask agent about selection    | Mod+Alt+A                       |

Bold, italic, and underline use **Mod+B**, **Mod+I**, and **Mod+U**, and
headings use **Mod+Alt+0** to **Mod+Alt+6**. **Mod+/** toggles comments.
Clipboard, selection, undo, redo, find, and Tab indentation keep their usual
keys.

## Change a shortcut

Open **Settings → Keyboard shortcuts** (**Mod+K Mod+S**), select an action, and
press the new keys. A shortcut can be one key combination, or up to four in a
row separated by pauses, like **Mod+K S**. Press **Enter** to finish or
**Escape** to cancel.

- **Clear** leaves an action without a shortcut.
- **Reset** restores one action's default, and **Reset all** restores every
  default.
- Two shortcuts conflict when they're the same, or when one starts the other.
  Fix conflicts before you save.
- Only the shortcuts you change are saved, so the others pick up new defaults.

Sequences must be finished within a second. While you type in the editor or a
text field, only shortcuts that start with Mod, Ctrl, or Alt work, so **N P**
types letters there.

## Vim and Emacs

Choose **Vim** or **Emacs** in **Settings → Editor → Keymap**. Open editors
switch as soon as you save.

Inside the editor, the keymap wins when it uses a Ctrl or Alt key that is also an
app shortcut. For example, Ctrl+B pages up in Vim instead of making text bold.
**Settings → Keyboard shortcuts** marks the shortcuts that give way. Save, Save &
compile, Clean build, and switching tabs always keep their keys. On macOS, Mod is
Cmd, which neither keymap uses.

Undo in Vim and Emacs uses the editor's history, shared with collaborators'
edits. Vim commands such as `:w` don't run app actions.
