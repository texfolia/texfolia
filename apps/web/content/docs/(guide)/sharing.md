---
title: Sharing
description: Give people access to a project, change their roles, and create share links.
---

Manage who can open a project in the workspace's **Collaboration** panel, under
**Project access**. For a personal project, only its owner manages access. For an
organization project, the organization's owners and admins do. See
[Organization projects](#organization-projects).

## Roles

| Role            | Can do                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Can view**    | Read files, the PDF, comments, and the scratchpad, and ask the [assistant](/docs/ai-assistant) read-only questions |
| **Can comment** | Everything viewers can, plus add, reply to, and resolve [comments](/docs/collaboration#review-comments)            |
| **Can edit**    | Everything commenters can, plus edit and manage files, compile, use Git, and edit the scratchpad                   |

When someone has access in more than one way, such as from a team and from a
share link, the role with the most access applies.

## Share with people

Enter a person's account email, choose a role, and select **Share**. Adding
someone emails them a link to the project. Sharing doesn't create an account,
and the response is the same whether or not the email has one.

- To change someone's role, choose a new role next to their name.
- **Remove** takes away their access immediately. The project leaves their
  project list, and an open workspace loses access.
- Only the people who manage access see email addresses. Everyone else sees
  names.

You can share with new people, and email share links, 10 times a minute and 50
times a day. Role changes, and links you don't email, don't count toward this
limit.

## Share links

A share link gives access to anyone who has it. Choose its role when you create
it.

- Someone who opens a link while signed in gets the link's role, like any
  collaborator. The project then appears in their project list.
- **Can view** links also work without an account. Signed-out visitors can read
  the files and PDF, but not comments or the scratchpad, and they can't use the
  assistant. Collaborators don't see their cursors.
- **Can comment** and **Can edit** links ask the visitor to sign in first.

Links work like this:

- A project can have up to 10 links.
- The full link is shown only once, when you create it. Copy it then, or create
  another.
- To send the link, enter an email under **Email link to** when you create it.
  Otherwise no email is sent.
- Links don't expire. **Revoke** a link when it's no longer needed. Anyone using
  it loses access right away.
- Links stop working while the project is in the trash, and work again when it's
  restored. Transferring a personal project revokes all of its links.

## Organization projects

Organization projects add two more ways to share:

- **Everyone in the organization** gets one role for the project, or **No
  access**. New projects start at **Can edit**.
- **Share with a team** gives every member of a team a role.

You can also share with individual members by email. Owners and admins of the
organization can always edit and manage access. See
[Organizations](/docs/organizations).
