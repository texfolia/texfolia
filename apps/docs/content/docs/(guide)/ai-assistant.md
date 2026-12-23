---
title: AI agent
description: Look up citations, review manuscripts, and fix LaTeX errors with Texfolia's built-in agent.
---

Ask Texfolia's agent to look up citations, review a manuscript, or fix a LaTeX
error and check the next build. Open it from the **Agents** sidebar on the left,
from **View → Agents sidebar**, or from the status bar.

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
  message, and the agent reads the file. The arrow keys move through the
  list, **Enter** or **Tab** picks, and **Escape** closes it.
- **Ask AI about selection**, in the editor's right-click menu, quotes the
  selection in your message.
- **Fix with AI**, in **Problems** and the editor's quick fixes, puts the
  problem in your message.

These only fill in your message. Nothing is sent until you send it.

## What it can do

Choose a chat mode for the agentic workflow you want to run.

- **Edit.** Ask the agent to diagnose a build failure. It can read the
  diagnostics, find and edit the source, then compile again to check the fix.
  With edit access, it can also create, rename, move, and delete files.
- **Research.** Ask the agent to search Crossref, arXiv, or Semantic Scholar,
  or look up a DOI, arXiv ID, or ISBN for citation metadata and BibTeX. It cites
  every source it finds.
- **Review.** Ask the agent to check a manuscript and point out specific
  passages. It reports each finding with its file and the quoted text. Review
  mode leaves the manuscript unchanged.

The agent has read-only access to the [scratchpad](/collaboration/#scratchpad).
It can also check Git status and diffs. In **Edit** mode, you can explicitly ask
it to commit, push, pull, or switch branches.

Replies keep running on Texfolia's servers. Close the tab or lose your
connection, and the chat catches up when you come back. **Stop** ends a reply
wherever it's running, and so does losing access to the project.

## What it may do

Each chat has an access level, and **Settings → AI** sets the default:

- **Read only.** The agent can read and answer, and nothing else.
- **Ask for risky changes.** It comments and compiles on its own, and asks
  before it changes files or uses Git.
- **Full access.** It doesn't ask.
- **Custom.** Choose **Allow**, **Ask first**, or **Never** for each kind of
  action.

When the agent asks, the chat shows the exact change. **Approve** runs it and
**Reject** tells the agent you declined. Either way, the agent then continues.

## Review and undo changes

File edits save immediately and appear as diffs in the chat. Choose **Revert
this edit** or **Revert all edits** to undo them. You can also remove files the
agent created and undo renames.

**Undo changes from here**, on one of your messages, undoes every change the
agent made after it, newest first. The chat keeps its messages.

- An edit to text that someone has changed since is left as is, and listed with
  the reason.
- Deleted files and Git actions can't be undone from the chat.
- Undoing counts as your edit. Collaborators see it, and the editor's **Undo**
  takes it back.

## Project instructions and skills

The agent follows the same open file conventions as other coding agents, so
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
The agent reads an instruction file or skill only when it's relevant to
your request.

These files, like any project file, can't authorize the agent to do anything
you didn't ask for, such as deleting files or changing Git. Collaborators and
imported repositories can add them, so the agent treats them as untrusted.
