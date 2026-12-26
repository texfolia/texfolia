---
title: Editor workspace
description: Panels, tabs, files, search, the visual editor, inserting figures and tables, previews, and the command palette.
---

Opening a project opens its workspace. The project switcher and the **File**,
**Edit**, **Insert**, and **View** menus are at the top, with editor tabs and
previews below them. Select the current project name at the top left to search
and switch between projects you can access without returning to the dashboard;
recently opened projects appear first, and pending edits are saved before
switching. The **Agents** sidebar is on the left, one switchable sidebar is on
the right, and the status bar is at the bottom.

In the shortcuts below, **Mod** is **Cmd** on macOS and **Ctrl** everywhere
else. You can change most of them; see [Keyboard shortcuts](/keyboard-shortcuts/).

## Right sidebar

Switch views with the icons at the bottom right of the status bar, or the
**View** menu.

| View    | What it shows                                                             |
| ------- | ------------------------------------------------------------------------- |
| Files   | The project's files and folders, and generated files under `out`          |
| Outline | The main document's sections, following `\input` and `\include`           |
| Search  | Text matches across every file in the project                             |
| Git     | Changes, commits, and branches. See [Git integration](/git-integration/). |

## Status bar

The status bar shows problems, compile logs, the compile state, the main
document's word count, who else is online, the scratchpad, the Git branch, and
the cursor's line and column. Select the compile state to start a build.
Select a collaborator to open the file they're in, or follow them as they move
between files.

## Files

Single-click a file to open it in a preview tab, shown in italics. The next file
you open replaces it. Double-click a file or tab, start editing, or choose
**Keep open** to keep the tab.

- Create, upload, and export from the **File** menu. Right-click a file or folder
  for its actions: rename, move, delete, set as main document, and more.
- Drag a file onto a folder to move it. Drop files or folders from your computer
  onto a folder to upload them. Dropped folders merge into folders with the same
  name.
- The workspace plan sets file and project storage limits. See
  [Plans and billing](/billing/).
- The `out` folder holds the files your last build generated, such as the PDF.
  You can open and download them, but not edit them.
- Right-click a tab to close it, other tabs, all tabs, or tabs to the right.
  Closing a tab never loses edits.

## Go to file and the command palette

**Go to file** (**Mod+P**) finds files by fuzzy match, with recently used files
first. End your query with `:12` or `:12:3` to jump to line 12, or line 12,
column 3.

**Command palette** (**Mod+Shift+P**) finds commands. Typing `>` in Go to file
does the same. Firefox reserves Ctrl+Shift+P for private windows, so use
**Mod+P** and `>` there.

## Outline and search

**Outline** lists the main document's parts, chapters, sections, and paragraphs,
including files it pulls in with `\input` and `\include`. Select a heading to
jump to it.

**Search in project** (**Mod+Shift+F**) finds text in every text file, including
edits that haven't been saved yet. Select a result to open its file at the
match. Results stop at 1,000 matches. **Find** in the **Edit** menu searches only
the current file.

## Inserting figures and tables

In a `.tex` file you can edit, choose **Figure…** or **Table…** from the
**Insert** menu, the editor toolbar, the editor's right-click menu, or the
command palette. A form opens beside the toolbar and inserts the environment at
the cursor as one change, so a single undo removes it.

- **Figure** lists the project's images, or uploads one from your computer.
  Pick **Choose later** to type the path yourself; the cursor waits in
  `\includegraphics{}`. Width defaults to `0.8\linewidth`, and the figure is
  centered.
- **Table** has a size grid of up to 8 rows and 10 columns. Use the arrow keys
  or the pointer to pick a size. Tables use booktabs rules by default, put the
  caption above, and leave the cursor in the first cell.
- Both default to the `[htbp]` placement. **Exactly here (H)** needs the
  `float` package, and **Span both columns** uses `figure*` or `table*`.
- The label follows the caption, as `fig:` or `tab:` and the caption's first
  words, until you edit it. A label already used in the project is flagged, and
  you can take a free one instead.
- Captions can hold `$math$` and commands. `%`, `&`, `#`, `_`, and `^` outside
  math are escaped for you.
- Packages the result needs, such as `graphicx`, `booktabs`, or `float`, are
  suggested above the editor. Nothing is added to your preamble until you
  select **Add**.

## Visual editor

`.tex` files open as LaTeX source. Select **Visual editor** in the editor
toolbar to edit the same file as formatted text, and **Source editor** to go
back. Each file remembers your choice in this browser. Collaborators choose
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
- **Insert figure**, **Insert table** and **Insert citation** in the command
  palette open the same forms. Figures need the `graphicx` package in your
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

**PDFs** scroll through every page. Zoom with fit to width, fit to page, presets,
or Mod + scroll. **Find in PDF** (**Mod+F** in the PDF) ignores case, line breaks,
and hyphenation. Protected PDFs ask for their password.

When a build finishes, the new PDF replaces the old one without moving your page,
scroll position, zoom, or rotation.

**Markdown** files open a live preview with **Mod+Shift+V**.

## Problems and logs

The bottom panel holds **Problems**, **Logs**, and **Terminal**. Open it from
**View → Panel**, the status bar, or **Mod+J**. It never opens on its own. See
[Compiling](/compiling/#problems-and-logs).

Texfolia has no shell. **Terminal** points you to **Logs**.

## Layout

Drag the dividers between panels to resize them, or focus one and use the arrow
keys. Your layout is saved in this browser, for each project. On narrow screens
only one sidebar opens at a time.

## Signing out

Edits you make offline are kept in your browser until they sync. Signing out
removes them from this browser, so Texfolia warns you first if any haven't
synced. Cancel, reconnect, and wait for them to sync before you sign out.
