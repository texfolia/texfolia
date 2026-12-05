---
title: Projects
description: Create, import, organize, copy, transfer, and delete projects.
---

**Projects** lists every project you can open: your own, projects shared with
you, and your organizations' projects. **Recent projects** shows the six that
changed most recently.

## Create a project

Choose **New project**, or press **N**, then **P**. You can change that shortcut
in [Keyboard shortcuts](/docs/keyboard-shortcuts).

| Choice          | What it does                                                                                             |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| Blank           | Creates a project with an empty `main.tex`.                                                              |
| Template        | Copies a starter: Article, Two-column article, Thesis, or Slides.                                        |
| Git repository  | Imports a GitHub or GitLab repository. See [Git integration](/docs/git-integration#import-a-repository). |
| Files or folder | Uploads files from your computer and keeps their folder structure.                                       |

Uploads accept up to 400 files. See [Plans and billing](/docs/billing) for file and
project storage limits. An import that fails creates nothing.

A project made from a template has its own copy of the starter's files,
including a `texfolia.toml` that names `main.tex` as the main file. Editing it
doesn't change the template or any other project. The starters are original
and free to use without attribution. None of them is an official journal or
university template, so check any submission rules you have to follow.

## Find and sort projects

Filter the list by name or tag, and sort it by name, number of collaborators,
tags, or last update. The collaborators column shows how many people have
access, **Personal** when only you do, or **Organization** for an
organization's projects.

## Tags

Tags are private to you: collaborators never see your tags, and you never see
theirs. You can tag any project you can open, including ones you only view. A
project takes up to 12 tags, each up to 32 characters. Tag names are stored in
lowercase.

## Project actions

Each row's menu has these actions. The ones you see depend on your access.

| Action             | Who can use it                                          |
| ------------------ | ------------------------------------------------------- |
| Open               | Anyone with access                                      |
| Rename             | Editors                                                 |
| Your tags          | Anyone with access                                      |
| Share              | People who manage access. See [Sharing](/docs/sharing). |
| Download ZIP       | Anyone with access. Contains the saved source files.    |
| Duplicate          | Anyone with access                                      |
| Transfer ownership | The owner, or an organization owner or admin            |
| Move to trash      | The owner, or an organization owner or admin            |

To download sources with unsaved edits, or with the files your last build
generated, use **File → Export project** in the workspace.

### Duplicate

**Duplicate** copies the saved files, folders, and formatting and spelling
settings into a new personal project named "… copy". Copying an organization's
project also creates a personal project, owned by you.

The copy starts with none of the original's collaborators, share links,
comments, chats, tags, Git link, builds, or scratchpad. Changes to one project
never affect the other.

### Transfer ownership

- You can transfer a personal project to one of its collaborators. To transfer
  it to someone else, share it with them first.
- An organization owner or admin can transfer an organization project to a
  member. It becomes that member's personal project, and other members lose
  access.
- After a transfer, the previous owner keeps edit access as a collaborator. The
  new owner can change or remove it.
- Other collaborators keep their access. All share links stop working.
- If the new owner already has a project with the same name, a number is added
  to the name.

## Trash

**Move to trash** closes the project for everyone. It leaves everyone's project
lists, and its share links stop working. Open **Trash** in the Projects sidebar
to see your trashed projects.

- **Restore** brings back the project's files, collaborators, share links,
  comments, chats, tags, Git link, and scratchpad. Builds are not kept, so
  compile again. If you've reused the name meanwhile, a number is added to it.
- **Delete permanently** removes the project and everything stored with it. This
  can't be undone. It never touches the Git repository or any duplicates.
- Projects are deleted permanently after 30 days in the trash.

Only the owner of a personal project, or an organization owner or admin, can
see, restore, or delete a trashed project.
