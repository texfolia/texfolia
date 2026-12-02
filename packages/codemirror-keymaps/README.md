# @texfolia/codemirror-keymaps

Private. Vim and Emacs keymaps for CodeMirror.

- `.`: keymap names and labels, and the Ctrl and Alt chords each binds, so
  shortcut handling works before a keymap loads. No CodeMirror imports.
- `./extension`: loads a keymap's package on first use, and `keymapHistory`,
  which lets an editor with its own history (a Yjs undo manager) handle undo
  and redo.

A test checks the chord lists against `@replit/codemirror-vim` and
`@replit/codemirror-emacs`. See
[docs/architecture/web-packages.md](../../docs/architecture/web-packages.md).
