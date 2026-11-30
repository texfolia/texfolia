---
title: Plans and billing
description: Free, Pro, and Team plans, AI usage, and spending caps.
---

Prices are in US dollars, per month, before tax.

| Feature           | Free                                | Pro                                 | Team                                    |
| ----------------- | ----------------------------------- | ----------------------------------- | --------------------------------------- |
| Price             | Free                                | $15                                 | $20 per member                          |
| Projects, editors | No limit                            | No limit                            | No limit                                |
| Source storage    | 10 MiB per file, 50 MiB per project | 10 MiB per file, 50 MiB per project | 10 MiB per file, 50 MiB per project     |
| Git               | GitHub and GitLab                   | GitHub and GitLab                   | GitHub and GitLab                       |
| Compile timeout   | 15 seconds                          | 5 minutes                           | 5 minutes                               |
| AI assistant      | Not included                        | Model cost + 20%                    | Organization projects; model cost + 20% |

Compiling on every plan is subject to fair use.

## Pro

Upgrade in **Settings → Billing**, or from the pricing page. Manage invoices,
payment methods, your billing address, and tax IDs, or cancel, from the Stripe
customer portal linked there.

## Team

Team is for an [organization](/organizations/). It costs $20 per member per
month, with no base fee. Every member is a seat, including owners and admins.
Pending invitations don't count.

Choose **Upgrade to Team** on the pricing page, or open **Settings → Billing**.
Pick an organization or create one, then check out. Only owners and admins can
change billing.

Adding or removing members, or members leaving, changes the number of seats,
with prorated charges.

Each member gets:

- Pro compile limits in every project, not only the organization's
- The AI assistant in the organization's projects, paid by the organization

A personal Pro subscription and an organization's Team subscription are billed
separately.

## AI usage

AI usage isn't included in the plan price. Each request costs what the model
provider charges plus 20%, and is billed monthly with your subscription.

**Who pays**

- In an organization's projects, the organization pays for its members. If it
  has no Team subscription, a member's personal Pro subscription pays.
- Everywhere else, including your personal projects and other organizations'
  projects, you need Pro, and you pay.
- Collaborators who aren't members never bill the organization.

**Spending caps**

Caps reset each calendar month (UTC) and count usage before tax.

- Your own cap covers all your usage. It's $20 by default. Change it in
  **Settings → AI** or **Settings → Usage**. Set it to $0 to pause AI.
- Each organization has a shared cap on everything billed to it, $100 by
  default. Only owners and admins can change it, under **AI usage** in
  **Settings → Billing**.

A request can be refused shortly before you reach a cap, because Texfolia
reserves its highest possible cost before running it. You're charged only for
what the request actually costs.

See [Settings → Usage](/settings/#usage) for charts of your spending.
