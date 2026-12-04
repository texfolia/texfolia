# Editor workspace

The workspace has File, Edit and View menus above the dock, an Agents sidebar on
the left, one switchable sidebar on the right, and a status bar below. Use the
bottom-right icons or View menu to switch Files, Outline, Search, Git, Comments
or Collaboration.
Git actions stay in the Git view. Settings opens as a dialog with a sidebar for user preferences and project settings. Changes use Apply, Save, and Cancel. Closing a dirty draft prompts before discarding. See [Settings](settings.md).

The status bar shows Problems, compile logs, compile state, the main document's
word count, live collaborators, the scratchpad, the git branch when a repository
exists, and the active file and the editor’s line and column.
The Comments button shows how many threads are unresolved. The collaborators menu
lists who is online and the file each person has active. Choosing a person opens that
file, and following them keeps opening the file they move to.
Compile state also starts a build. PDF files open as ordinary preview tabs when
selected in the Files tree; no empty PDF viewer opens with the workspace.

Only visible editor tabs keep a live editor. A hidden tab unmounts its editor
and keeps its selection, scroll position and undo history, so switching back
restores them. Edits made by collaborators while the tab is hidden still merge.

## Main document

A project compiles its main document. Choose it with **Set as main document** in a
`.tex` file's context menu in Files, the command palette, or Settings → Project.
A star marks it in Files. The choice is `[compile] main` in the project's
`texfolia.toml`, shared with collaborators as the file syncs. Renaming or moving the
file or its folder in the workspace updates the path. Deleting the file keeps the
path, so the choice returns when a file comes back there, as after a Git branch
switch.

Without a choice, or while its file is missing, the main document is `main.tex`,
else the first `.tex` file, outermost folders first (`projectMainFile` in
`#/lib/projects/main-file`). Share links open it first, duplicates keep it, and
the assistant's `compile` tool uses it by default.

## Go to file and the command palette

**Go to file** (Mod+P) finds project and build files by fuzzy match. Files used last
come first, and the current file last. End the query with `:12` or `:12:3` to open
a line and column. A query that starts with `>` searches the workspace's commands
instead, as does the **Command palette** (Mod+Shift+P). Firefox keeps
Ctrl+Shift+P for private windows, so use Mod+P and `>`, the View menu, or another
binding there. File, Edit, and View show each item's current shortcut.

## Previews

Images (PNG, JPG, GIF, WebP, AVIF, BMP, ICO, and SVG) show their dimensions over a
grid that reveals transparency, with zoom presets, Ctrl/Cmd + scroll, and fit. SVG
uploads are text, so they open as source and **Open image preview** shows the live
image beside it. Share links use the same previews.

PDFs scroll through all of their pages; only those near the viewport are drawn.
Zoom has fit to width, fit to page, presets, and Ctrl/Cmd + scroll around the pointer.
**Find in PDF** (Mod+F while the PDF has focus) ignores case, line breaks, and
hyphenation. **Print** draws each page as an image into a hidden frame, because the
security policy allows no PDF plugin. Protected PDFs ask for their password in a
dialog.

A new build loads behind the PDF on screen and replaces it once its visible pages
are drawn. The page, scroll position, zoom, and rotation stay. Hiding the tab keeps
them too.

## Spelling and grammar

LaTeX documents (`.tex` and `.ltx`) are checked for spelling and grammar as
you type, with [Harper](https://writewithharper.com) (`harper.js`, Apache-2.0).
Spelling mistakes get a red wavy underline and grammar problems a blue one.
Hover one for Harper's message, up to five suggestions, and, for spelling,
**Add to dictionary**. These lints stay in the editor and are not listed in
Problems.

Only prose is checked. Commands, environment names, math, comments, verbatim
material, `\label`, `\ref` and `\cite` keys, file, unit and glossary arguments,
and the preamble (except `\title`) are skipped. The checker and the word count
share `@texfolia/latex-prose`. Its `proseRuns` turns a check-mode
`ProseDocument` into runs of plain text (paragraphs, headings, captions and
footnotes, list items, table cells), each with a map back to the source:

- Spacing, ties and line breaks become one space; punctuation is kept; `--`
  and `---` become dashes; markup such as `\emph{` disappears; and accent
  commands such as `caf\'e` are read as the letters they typeset.
- Math becomes `X`, citations `[1]` and references `1`, so sentences around
  them stay whole. Lints on a placeholder are dropped, and so are grammar lints
  right next to one, such as "a $x$" versus "an $x$".
- A list item, table cell or the text after a footnote may start in lowercase,
  so a capitalization lint at its start is dropped.
- Spelling lints on acronyms, numbers and single letters are dropped, as
  before.

A suggestion is offered only when the flagged text reads exactly the same in
the source, so applying it can't break markup. Package and class files are not
checked.

Each project picks its language in Settings → Project → Spelling and grammar:
English (US), the default, English (UK), English (Canada), or Off, plus a
**Grammar checking** checkbox that is on by default. With grammar off, only
Harper's spelling and typo lints are shown. Projects saved with French, German
or Spanish, which Texfolia no longer checks, read as Off.

Harper runs in a Web Worker (`harper.worker.ts`) with its slim WebAssembly
binary (about 20 MB, 7 MB compressed), which Vite emits as a hashed asset. It
is fetched only when an English project opens a LaTeX file, and browsers keep
it. The checker remembers each run's lints, so an edit checks only the runs it
changed. Runs on or near the screen are checked first and the rest follow in
the background, in batches, so typing is never queued behind a whole thesis.

The personal dictionary is in Settings → User → Spelling, where you can add or
remove words. It applies to every project and is stored with the
other browser-local preferences. Lowercase entries also accept capitalized
forms. **Add to dictionary** saves immediately, including for viewers.

`bun run --cwd apps/web test:spelling` checks the worker, Harper loading,
spelling and grammar lints, suggestions and the personal dictionary in
Chromium.

## Asking the assistant

**Ask AI about selection**, in the editor's context and overflow menus, quotes the
selection, or the cursor's line, in the assistant's message. Nothing is sent until
you send it. See [the assistant guide](ai-assistant.md).

`bun run --cwd apps/web test:editor-features` checks the main document, go to file,
previews, and the assistant's changes in Chromium.

## Bottom panel

Problems, Logs, and Terminal share a bottom panel below the dock. It is closed by default
and opens only when you choose it: View > Panel, Problems, Logs, or Terminal, the
status-bar Problems and logs buttons, or Mod+J. A failed compile does not open it. Drag the
divider or use its arrow keys to resize it; Home and End choose its smallest and largest size.
The sidebars' dividers work the same way.

Problems lists browser diagnostics and the diagnostics the compiler read in the
whole log of the last compile. Selecting
a problem pins its file and jumps to the reported line. **Fix with AI** writes the
problem into the assistant's message for you to send; it is also a quick fix in the
editor.

Logs lists the `compileHistoryLimit` (10) most recent compiles of the project and
shows the selected compile’s timeline and raw TeX log. The log is cut in the
middle past 512 KiB, with a link to the whole log for the latest compile. Times are shown in your
local time with the time zone labeled. Received, accepted, started, first PDF
byte, LaTeX finished and published are server instants. Sent, first browser
byte, notified and rendered are measured in the browser with `performance.now()`
and placed on server time from the submission round trip, marked with ≈. The
browser’s wall clock is never used. The timeline shows the coordinator’s 300 ms
debounce as a debounce, and names the overflow queue only when that path ran.
The container row distinguishes a cold start, with or without a restored cache,
from a warm or editor-prewarmed container. LaTeX run duration is positioned from
engine durations, so it has no clock time of its own. Logs never shows usage or
fair-use limits. Project members and full-project share links can read logs and
timelines; PDF-only links cannot.

Terminal is a placeholder that points to Logs. Texfolia offers no shell.

Files shows only folders and files, with compact square rows flush to the panel
edges. Create, upload, export and path repair open from the File menu; row
context menus provide the existing file and folder actions.

Dragging a row onto a folder, or onto a file in that folder, moves it there
through the same rename call as **Move**, so collaborators see it on their next
metadata sync. Files and folders dropped from the desktop upload into the
target folder; dropped folders merge into existing folders of the same name.
Every path and the 10 MiB per-file limit are checked before anything is stored,
so a rejected drop changes nothing. `out/` accepts no drops, and name conflicts
show the usual error. The context menu's **Move** and **Upload** remain the
keyboard alternatives.

Single-clicking a source or an `out` file opens an italic preview tab. The next
preview replaces it. Double-clicking a row or tab, editing a source, or choosing
**Keep open** pins it. Opening an existing file focuses its tab. Tab context menus
close one tab, other tabs, all tabs, or tabs to the right in the same group. Edits
remain in the existing collaboration and draft storage when a tab closes.

Signing out warns that unsynced edits will be discarded, then removes the
current user's `texfolia.yjs.<userId>.*` IndexedDB databases from this browser.
It also removes legacy `texfolia.project.<projectId>.sources` recovery drafts,
which are shared across accounts, and the current user's workspace layouts,
which can contain Markdown preview text.
Open editors using those databases close and return to the home page. Cancel
sign-out and reconnect to save offline edits first. Saved documents synchronize
again after sign-in. Appearance and editor preferences remain. If deletion is
blocked, sign-out shows a retryable error after ending the server session.
Close other Texfolia tabs and retry, or clear Texfolia's site data if the browser
cannot remove the databases. Account deletion is a separate email-confirmed
flow and does not invoke this client cleanup.

Generated files appear under an ordinary `out` folder within the project tree.
They remain read-only build artifacts and support open and download. Source
files, folders, the editor, tabs, git changes and collaborators have context
menus that reuse the existing actions and permissions.

Outline shows section headings from the main document, following `\input` and
`\include` in document order. It nests `part`, `chapter`, `section`, `subsection`,
`subsubsection`, `paragraph` and `subparagraph`, ignores comments and verbatim
material, and guards include cycles. Selecting a heading pins its source and
jumps to its line.

Search finds literal text across every text file in the project, including
unsaved collaborative edits, so it matches what open editors show. Binary files
are skipped. Results list each path with line numbers and a highlighted excerpt;
selecting one pins its file and selects the match. Enter opens the first result.
Match case is off by default, and results stop at 1,000 matches. Open it with
Edit > Search in project or Mod+Shift+F, which also seeds the query from a
single-line editor selection. Viewers can search; editing still follows file
permissions. Find in the Edit menu still searches only the active file.

Comments lists review comment threads anchored to source ranges. Add one from the
editor toolbar or context menu; commented ranges are highlighted and marked in the
gutter. Type `@` in a comment, reply, or edit to mention a collaborator with access
to the project; mentions appear as clickable user chips and notify the person in
the **Notifications** menu in the workspace header (and by email). See
[Review comments](project-controls.md#review-comments).

**Scratchpad** in the status bar or View menu opens the project's shared Markdown
notes as a tab. It is a rich-text (Tiptap) editor over the stored Markdown, with
live edits from collaborators, `@`-mentions of project collaborators as inline
chips, links, and the same preview (Mod+Shift+V), and saves itself. See
[Scratchpad](project-controls.md#scratchpad) and [Visual editing](#visual-editing).

## Visual editing

`.tex` and `.ltx` files open in the CodeMirror source editor. **Visual editor** in
the editor toolbar switches that tab to a Tiptap rich-text view of the same file;
**Source editor** switches back. The choice is per user and per file, kept in
`localStorage` (`useEditorMode` in `visual-editor.tsx`); every collaborator
chooses for themselves. `.sty`, `.cls`, `.bib`, Markdown and other files stay
source-only (`hasVisualMode` in `#/lib/rich-text/formats`).

The stored document never changes type. It is still the file's `Y.Text("source")`
(and the scratchpad's Markdown in its own `Y.Text`). Tiptap is a view of that
text, kept in step by `SourceBinding` (`#/lib/rich-text/binding.ts`), not by
Tiptap Collaboration or a `Y.XmlFragment`:

- **Parsing is exact.** `parseLatex` and `parseMarkdown` turn source into the
  schemas in `#/lib/rich-text/latex` and `#/lib/rich-text/markdown`. Every node
  keeps the markup it does not show (gaps between blocks, command spellings,
  optional arguments, list markers), and each block and inline group is checked
  against its source. What does not round-trip becomes a raw node holding the
  exact text, so `serialize(parse(source)) === source` for any input; the unit
  tests check this on fixtures and random input.
- **Local edits** are serialized and written to the `Y.Text` as the smallest
  character changes (`textChanges`), so comment anchors and collaborators'
  cursors in unchanged text stay put. Typed text is escaped (`%` becomes `\%`).
- **Everything else** (peers, the assistant, undo, source mode in another
  browser) changes the `Y.Text`; the binding parses it and patches only the
  nodes that differ. After typing pauses it does the same for local edits, so
  the view shows what the source means. An empty paragraph the cursor is in,
  which source cannot hold, survives this.
- **Undo** uses the file's `Y.UndoManager`, shared with source mode.
- **Raw nodes** (the preamble, figures, tables, unknown commands, comments)
  are edited as source in place; the edit replaces their source range in the
  `Y.Text`. Insertions that produce source (figures and tables from the NAT-500
  forms, citations from Add reference, pasted images and spreadsheet tables,
  pasted LaTeX) go through the same path.
- **Positions** map both ways with a `SourceMap` built while serializing.
  Comment ranges, collaborators' cursors (the same awareness `cursor` field
  `y-codemirror.next` uses, so source and visual mode see each other),
  SyncTeX's line, and jumps from the PDF or Problems use it.

The workspace reaches either editor through `EditorHandle`
(`#/lib/editor/handle.ts`), which speaks in source offsets. Find, Format and
line wrapping switch to source mode. Spelling uses the browser's checker in
visual mode. `bun run --cwd apps/web test:visual-editor` checks source as the
default, typing and formatting, a source-mode peer, undo, raw edits, presence,
scratchpad mentions and the assistant prompt in Chromium.

Chat history is a separate sidebar to the left of Agents, hidden by default.
The bottom-left history button opens it without embedding a thread list above
the conversation. History and Agents can be resized independently.

Sidebar visibility, widths, the right view, the bottom panel’s state and
Dockview’s serialized layout are
stored under `texfolia.workspace.layout.v1:<userId>:<projectId>` in localStorage.
Drag the dividers or use their arrow keys to resize. On narrow screens only one
sidebar opens at a time, and PDFs follow the same tab placement as other files.
Invalid layout data falls back to the default arrangement. Browser storage
failure does not prevent editing. Chat history is stored on the server; see
[the assistant guide](ai-assistant.md). Git is optional; see
[Git integration](git-integration.md).

The app uses shadcn’s `base-nova` component style. Panel headers use small ghost
buttons. Editor and PDF secondary tools live in an overflow menu to keep the
working area clear.
