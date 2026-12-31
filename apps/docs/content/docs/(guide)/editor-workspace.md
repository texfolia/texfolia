---
title: Editor workspace
description: Panels, tabs, files, search, the visual editor, previews, and the command palette.
---

Opening a project opens its workspace: a bar at the top, a sidebar on each side,
your files in tabs between them, and a status bar at the bottom.

In the shortcuts below, **Mod** is **Cmd** on macOS and **Ctrl** everywhere
else.

## Top bar

- Select the logo to go back to your projects.
- The **File**, **Edit**, **View**, **Insert**, **Format** and **Help** menus
  hold every command, with its shortcut. On a phone they are behind one menu
  button. In a `.tex` file, **Insert** and **Format** work in both the source and
  the visual editor.
- The box with the project's name opens the
  [command palette](#command-palette).
- **Export** (the download icon), **Share** and **Compile** are at the top right.
  **Export** downloads the last PDF, or the whole project as a ZIP.

## Sidebars

Open a panel with its icon in the status bar, and select the icon again to close
it. These start in the left sidebar:

| Panel   | What it shows                                                             | Shortcut    |
| ------- | ------------------------------------------------------------------------- | ----------- |
| Project | The project's files and folders, and the files your last build generated  | Mod+Shift+E |
| Search  | Text matches across every file in the project                             | Mod+Shift+F |
| Outline | The main document's sections, following `\input` and `\include`           | Mod+Shift+O |
| Symbols | Symbols to insert                                                         | Mod+Shift+Y |
| Git     | Changes, commits, and branches. See [Git integration](/git-integration/). | Mod+Shift+G |
| Review  | Comments and suggested edits                                              | Mod+Shift+R |

**Chats** (**Mod+Shift+H**) and **Agent** (**Mod+Shift+A**) start in the right
sidebar. To move a panel to the other sidebar, drag its icon or right-click it.

## Tabs and panes

Files, PDFs, previews and changes open in tabs. A line along the top marks the
active tab, and what you open next opens in its pane.

- **New** (the plus icon) creates a file or folder, opens a file, or searches.
- **Split pane** adds an empty pane on the right (**Mod+\\**), on the left
  (**Mod+Alt+\\**), above (**Mod+Alt+Shift+\\**) or below (**Mod+Shift+\\**).
- Drag a tab to another pane, or to a pane's edge to split it.

## Editor toolbar

The toolbar above each file shows the file's path and the section your cursor is
in. Select a section to jump to its heading. On the right is the **Source** and
**Visual** switch.

## Status bar

On the left, next to the sidebar icons, are the Git branch, the number of errors
and warnings, the button for the bottom panel, and whether your work is saved or
compiling. On the right are the cursor's line and column, indentation, encoding,
line endings, the file's language, and the LaTeX engine. Select the branch to
open **Git**, or the engine to change it.

## Files

Single-click a file to open it in a preview tab, shown in italics. The next file
you open replaces it. Double-click the file or its tab to keep it.

- Right-click a file or folder to create, upload, rename, move, download, or
  delete.
- Drag a file onto a folder to move it.
- The workspace plan sets file and project storage limits. See
  [Plans and billing](/billing/).
- The project's name is the top folder. Right-click it to add or upload files
  there.
- The **output** folder holds every file your last build made, such as the PDF
  and the log. You can open and download them, but not edit them.
- Point at a tab to show its close button. Closing a tab never loses edits.

## Command palette

The **command palette** (**Mod+K**) finds commands and files. Type part of a
name, then press **Enter** to run the command or open the file. **Download ZIP**
is here too.

## Outline and search

**Outline** lists the main document's parts, chapters, sections, and paragraphs,
including files it pulls in with `\input` and `\include`. Select a heading to
jump to it.

**Search** (**Mod+Shift+F**) finds text in every text file. You can match case or
use a regular expression. Select a result to open its file at the match.
**Find in file** (**Mod+F**) searches only the current file.

## Visual editor

`.tex` files open as LaTeX source. Select **Visual** in the editor toolbar
to edit the same file as formatted text, and **Source** to go back. Each file remembers your choice in this browser. Collaborators choose
for themselves.

- The file is still its LaTeX source. Typing writes LaTeX: **Mod+B** adds
  `\textbf`, **Mod+I** adds `\emph`, and characters such as `%`, `&` and `$` are
  escaped for you. Type `$x$` for math.
- Headings, paragraphs, lists, quotes, links, math, citations and
  cross-references show formatted. Everything else, such as the preamble,
  comments and other commands, shows as LaTeX. Double-click it, or select it and
  press **Enter**, to edit its source in place. **Mod+Enter** or clicking away
  keeps the change; **Escape** cancels it.
- Figures, tables and citations open in a form the same way. Change a figure's
  image, width, caption and label; a table's cells, rows, columns and alignment;
  or a citation's sources and the text around them. Only what you change is
  written. **Edit source** opens the LaTeX instead, and so does anything that a
  form can't show without losing part of it.
- **Figure**, **Table** and **Citation** in the **Insert** menu open the same
  forms. Figures need the `graphicx` package in your
  preamble.
- Parts you don't edit are never rewritten, so collaborators in source mode see
  only your changes. You can both edit the file at once and see each other's
  cursors.
- Comments and **Ask agent about selection** work as they do in source mode. Pasted text that looks like LaTeX stays LaTeX.
- Undo and redo are shared with source mode. **Find**, **Format document** and
  line wrapping switch to source mode.
- `.sty`, `.cls`, `.bib` and other files have only the source editor.

## Previews

**Images** (PNG, JPG, GIF, WebP, AVIF, BMP, ICO, and SVG) open with their size,
zoom controls, and a grid that shows transparency. SVG files open as source;
choose **Open image preview** to see the image beside it.

**PDFs** scroll through every page. Pinch or Mod + scroll to zoom, or select the
percentage to fit the width or the page. **Find in PDF** (**Mod+F** in the PDF) ignores case, line breaks,
and hyphenation. Protected PDFs ask for their password.

In a dark theme, PDF pages are dark too. Pictures keep their colors, and the PDF
you download doesn't change. Select **Dark pages** above the PDF to switch.

When a build finishes, the new PDF replaces the old one without moving your page,
scroll position, zoom, or rotation.

**Markdown** files open a live preview with **Mod+Shift+V**.

## Problems and output

The bottom panel sits between the sidebars and holds **Problems** and
**Output**, the log of the last build. Open it from the status bar or with
**Mod+J**. See [Compiling](/compiling/#problems-and-logs).

## Layout

Drag the dividers between panels to resize them, or focus one and use the arrow
keys. Your layout is saved in this browser, for each project. On narrow screens
only one sidebar opens at a time.

## Signing out

Edits you make offline are kept in your browser until they sync. Signing out
removes them from this browser, so Texfolia warns you first if any haven't
synced. Cancel, reconnect, and wait for them to sync before you sign out.
