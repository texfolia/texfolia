---
title: AI assistant
description: Ask questions about your project, let the assistant edit files, and undo its changes.
---

The assistant can read your project, answer questions, edit files, compile, and
use Git for you. Open it from the **Agents** sidebar on the left, from
**View → Agents sidebar**, or from the status bar.

## Who can use it

- **Pro** subscribers can use it in any project they can open.
- **Team** members can use it in their organization's projects.

AI usage is billed separately from your plan. See
[AI usage](/billing/#ai-usage).

## Chats

Chats are saved for you and the project, and are private unless you share
them. In an organization's projects, the organization can let its owners and
admins see the titles of your private chats on its usage page. A private chat
says so while that's on. The
history button at the bottom left opens your chat list, where you can start,
rename, delete, and switch chats.

- Choose a model for each chat from the model picker. Set your default model in
  **Settings → AI**. If an organization doesn't allow the chat's model in its
  projects, the chat says so and you choose another.
- **Retry** replaces the last answer.
- You can keep 200 chats per project. A chat holds up to 1,000 messages.

## Asking about your work

- Type `@` to mention a project file, or `/` to pick one of the project's
  [skills](#project-instructions-and-skills). Each becomes a chip in your
  message, and the assistant reads the file. The arrow keys move through the
  list, **Enter** or **Tab** picks, and **Escape** closes it.
- **Ask AI about selection**, in the editor's right-click menu, quotes the
  selection in your message.
- **Fix with AI**, in **Problems** and the editor's quick fixes, puts the
  problem in your message.

These only fill in your message. Nothing is sent until you send it.

## What it can do

The assistant can list, search, and read files, read build logs and the
[scratchpad](/collaboration/#scratchpad), and check Git status and diffs.

If you can edit the project, it can also edit, create, rename, move, and delete
files, compile, and commit, push, pull, and switch branches. It changes Git only
when you ask it to. If you can't edit the project, it can only read.

It never edits the scratchpad.

## Review and undo changes

Each edit appears as a diff in the chat. Choose **Revert this edit** or **Revert
all edits** to undo them. Files the assistant created can be removed, and renames
undone.

**Undo changes from here**, on one of your messages, undoes every change the
assistant made after it, newest first. The chat keeps its messages.

- An edit to text that someone has changed since is left as is, and listed with
  the reason.
- Deleted files and Git actions can't be undone from the chat.
- Undoing counts as your edit. Collaborators see it, and the editor's **Undo**
  takes it back.

## Project instructions and skills

The assistant follows the same open file conventions as other coding agents, so
the files also work with any agent that runs on a clone of your project.

- `AGENTS.md` at the project root holds instructions for the whole project. An
  `AGENTS.md` in a folder applies to that folder. See [agents.md](https://agents.md).
- Skills live in `.agents/skills/<name>/SKILL.md`, in the
  [Agent Skills format](https://agentskills.io/specification): YAML front matter
  with a `name` matching the folder and a `description`, then Markdown
  instructions.
- Snippets are ordinary files. Put them anywhere, or in a skill's `assets`
  folder.

These are normal project files: they sync with Git and are included in exports.
The assistant reads an instruction file or skill only when it's relevant to
your request.

These files, like any project file, can't authorize the assistant to do anything
you didn't ask for, such as deleting files or changing Git. Collaborators and
imported repositories can add them, so the assistant treats them as untrusted.
