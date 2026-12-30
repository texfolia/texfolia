---
title: Git integration
description: Import, link, commit, push, pull, merge, and manage branches with GitHub and GitLab.
---

Texfolia works with repositories on GitHub and gitlab.com. It doesn't host
repositories itself: your Git host keeps the history. Git is optional. Editing,
compiling, sharing, and the agent all work without it.

Self-hosted GitLab isn't supported.

## Connect your account

Git uses your GitHub or GitLab account. The first time you use Git, Texfolia asks
the host for access to your repositories. The host decides which repositories you
can reach. Everyone uses their own account: collaborators never use yours.

Manage connected accounts in **Settings → Connections**. **Reconnect** if you
revoked access on the host. **Disconnect** stops push, pull, and import until you
connect again.

## Import a repository

On **Projects**, choose **New project → Git repository** and enter the
repository's URL. The project starts on the repository's default branch.

- Imports bring the last 50 commits. Earlier history stays on the host.
- Imports accept up to 1,000 files and 20 MiB of repository data. The project
  also follows the storage limits in [Plans and billing](/billing/).
- Symbolic links, submodules, and paths that differ only in case can't be
  imported.

## Link an existing project

To put an existing project on GitHub or GitLab, create an empty repository on the
host, then choose **Link repository** in the **Git** panel. Linking a repository that already has
commits isn't supported; import it as a new project instead. Personal project
owners, and organization owners and admins, can link and unlink.

## Commit, push, and pull

The **Git** panel lists your changed files under **Tracked** and **Untracked**,
including text you typed a moment ago. Select a file to see its changes in a tab,
or **View Diff** to see every file's.

- **Stage** the files you want in the next commit with their checkboxes, or
  select **Stage All**.
- **Commit** records the staged changes in the project. It doesn't push. When
  nothing is staged, the button is **Commit All** and commits every change. The
  sparkles button uses AI to draft a message from your changes, which you can
  edit before you commit. It uses [AI credit](/billing/#ai-usage).
- The button beside the branch does what's next with the host: **Publish** a
  branch that isn't there yet, **Pull**, **Push**, or **Fetch**. Its menu has
  all of them.
- **Push** sends commits to the host. It never force-pushes.
- **Pull** needs a clean working tree. It merges commits that don't conflict. If
  they do, see [Resolve a conflict](#resolve-a-conflict).
- Select the branch's name to switch to another branch, or type a new name to
  create one. Switching branches replaces the files with that branch's files.
- **Delete**, in the same list, removes the highlighted branch from the project,
  never from the host. You can't delete the branch you're on. If the branch has
  commits that no other branch has, Texfolia asks again before it deletes them.
- **History** lists the branch's recent commits.

Commits follow `.gitignore` files. The `out` folder is never committed.

Editors can commit. Push, pull, and switching to a branch from the host also
need access to the repository. Viewers can see changes and commits.

## Resolve a conflict

When a pull conflicts, the **Git** panel lists the files under **Conflicts**, and each one has
conflict markers around the two versions. Edit the files to keep what you want,
stage them, then commit to finish the merge.

**Abort merge**, in the panel's options menu, stops instead. The files that the merge changed go back to how
they were before the pull, and edits that anyone made to them since are lost.
Other files stay as they are.

## Unlink

**Unlink repository**, in the panel's options menu, disconnects the host. The
project keeps its files, branches and commits. Neither unlinking nor deleting a project
changes the repository on the host.
