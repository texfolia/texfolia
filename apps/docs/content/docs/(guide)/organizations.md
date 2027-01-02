---
title: Organizations
description: Shared projects and billing for a team.
---

An organization shares its projects with all of its members and pays for them on
one bill. Create one with a Team plan in **Settings → Billing**, then manage its
name, members, invitations, and teams in **Settings → Organizations**. See
[Plans and billing](/billing/#team) for pricing.

Members, roles, and teams need the Team plan. If the plan ends, members and
teams keep the access they have, but you can't invite anyone or add a team.

## Roles

Owners and admins can edit every organization project. Members get the access
each project gives them: a role for everyone in the organization (**Can edit**
by default), a role for one of their teams, or a role given to them directly.
See [Sharing](/sharing/#organization-projects).

| Action                                    | Owner | Admin | Member                 |
| ----------------------------------------- | ----- | ----- | ---------------------- |
| Open and edit organization projects       | Yes   | Yes   | As each project allows |
| Manage who can access a project           | Yes   | Yes   | No                     |
| Trash, transfer, and link projects to Git | Yes   | Yes   | No                     |
| Rename the organization                   | Yes   | Yes   | No                     |
| Invite and remove members and admins      | Yes   | Yes   | No                     |
| Manage billing and usage limits           | Yes   | Yes   | No                     |
| View the audit log                        | Yes   | Yes   | No                     |
| Change roles between member and admin     | Yes   | Yes   | No                     |
| Invite, promote, demote, or remove owners | Yes   | No    | No                     |
| Delete the organization                   | Yes   | No    | No                     |

Anyone can leave an organization, except its only owner. That owner first makes
someone else an owner, or deletes the organization. You can't delete your
account while you're the only owner of an organization.

## Audit log

Owners and admins can read the organization's audit log in **Settings →
Organizations**. Nobody can edit or delete its entries. It records:

- Organization renames
- Invitations: created, accepted, declined, canceled, and expired
- Members: added, removed, left, and role changes
- Teams: created, updated, and deleted, and their members
- Billing: plan started and changed, seat changes, cancellations, failed
  payments
- Sharing on organization projects: share links, the organization-wide project
  role, and collaborator and team access

Entries never contain passwords, access tokens, or share links.
