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
host, then link it from the **Git** view. Linking a repository that already has
commits isn't supported; import it as a new project instead. Personal project
owners, and organization owners and admins, can link and unlink.

## Commit, push, and pull

The **Git** view shows your changes and their diffs, including text you typed a
moment ago. Stage the files you want in the next commit.

- **Commit** records the staged changes in the project. It doesn't push. **Generate message** uses AI to draft a
  message from your Git diff. You can edit the draft before committing.
  Message generation is available on Pro and Team and uses AI credit.
- **Push** sends commits to the host. It never force-pushes.
- **Pull** needs a clean working tree. It merges commits that don't conflict. If
  they do, see [Resolve a conflict](#resolve-a-conflict).
- Create, switch, refresh, and delete branches from the **Git** view. Switching
  branches replaces the files with that branch's files.
- **Delete branch** removes a branch from the project, never from the host. You
  can't delete the branch you're on. If the branch has commits that no other
  branch has, Texfolia asks again before it deletes them.

Commits follow `.gitignore` files. The `out` folder is never committed.

Editors can commit. Push, pull, and switching to a branch from the host also
need access to the repository. Viewers can see changes and commits.

## Resolve a conflict

When a pull conflicts, the **Git** view lists the files, and each one has
conflict markers around the two versions. Edit the files to keep what you want,
stage them, then commit to finish the merge.

**Abort merge** stops instead. The files that the merge changed go back to how
they were before the pull, and edits that anyone made to them since are lost.
Other files stay as they are.

## Unlink

**Unlink** keeps the project's files and removes its Git history from Texfolia.
Push first to keep your commits. Neither unlinking nor deleting a project
changes the repository on the host.
