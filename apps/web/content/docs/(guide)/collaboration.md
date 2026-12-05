---
title: Collaboration
description: Live editing, review comments, mentions, and the shared scratchpad.
---

## Live editing

Everyone who can edit a project edits it together. You see each other's cursors
and edits as you type, and the status bar shows who's online and which file
they're in.

If you lose your connection, keep editing. Your edits are kept in your browser
and merge with everyone else's when you reconnect.

## Review comments

Comments let people discuss a passage without changing the source. Anyone with
**Can comment** or **Can edit** access can comment. Viewers can read comments.

- Select text and choose **Add comment** in the toolbar or the right-click menu.
  With nothing selected, the comment covers the cursor's line.
- Commented text is highlighted, and the gutter marks each open thread. Select a
  marker to open its thread.
- **Comments** in the right sidebar lists **Open** and **Resolved** threads by
  file. Select one to jump to its text.
- Anyone who can comment can reply, resolve, and reopen threads. Replying to a
  resolved thread reopens it.
- You can edit and delete your own comments. The person who started a thread,
  and editors, can delete the whole thread.

A thread follows its text as people edit it, and after Git pulls. If the text is
deleted, the thread stays and shows **text deleted**. Threads on deleted files
disappear.

Comments can be up to 10,000 characters. A thread holds up to 200 comments, and
a project up to 2,000 threads.

## Mentions

Type `@` in a comment or in the scratchpad to mention someone with access to the
project. They're notified in the workspace's **Notifications** menu and by
email. Later edits to the scratchpad don't notify people again for the same
mention.

## Scratchpad

Each project has a scratchpad: shared Markdown notes, such as to-dos and
decisions, that stay out of your document. Open it from the status bar or the
**View** menu.

- Editors edit it together, with live cursors. Viewers and commenters can read
  it. Visitors using a share link without signing in can't see it.
- It isn't a project file. It isn't in Files, search, builds, Git, ZIP exports,
  or duplicates.
- It's formatted text. Headings, lists, quotes, bold, links and code show as you
  write them, and Markdown shortcuts such as `# `, `- ` and `**bold**` work. It
  is stored as Markdown, so the preview and the assistant read the same notes.
- It saves as you type. **Mod+Shift+V** opens a Markdown preview.
- The [assistant](/docs/ai-assistant) can read it, but never changes it.
