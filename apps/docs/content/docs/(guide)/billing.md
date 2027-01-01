---
title: Plans and billing
description: Free, Pro, and Team plans, prepaid credit, AI usage, and limits.
---

Prices are in US dollars, before tax.

|                      | Free   | Pro   | Team             |
| -------------------- | ------ | ----- | ---------------- |
| Price a month        | $0     | $15   | $20 per member   |
| Price a year         | $0     | $144  | $192 per member  |
| Storage              | 500 MB | 10 GB | 10 GB per member |
| Compile time a month | 1 hr   | 10 hr | 10 hr per member |
| AI credit a month    | None   | $5    | $5 per member    |

On Team, what each member's seat includes goes into one pool that the whole
workspace shares. Five members share 50 GB, 50 hours, and $25 of AI credit, and
any of them can use more than their own part.

Compile time and AI credit start again each calendar month, in UTC. What you
don't use doesn't carry over. That is the same on monthly and annual plans.

Every plan has live editing, GitHub and GitLab, and the
[agent](/ai-assistant/). On Free, the agent runs on
[prepaid credit](#prepaid-credit).

## Pro

Pro is for your personal workspace. Choose it in **Settings → Billing** and pay
by card. Manage invoices, payment methods, your billing address, and tax IDs, or cancel, from
the Stripe customer portal linked there.

## Team

Team is for an [organization](/organizations/). It costs $20 per
member a month or $192 per member a year, with no base fee. Every member is a seat, including owners and
admins. Pending invitations don't count.

Open **Settings → Billing**, pick the organization, then choose Team. Only
owners and admins can change billing.

Someone who joins needs a seat. Texfolia shows what it costs before you send the
invitation, and charges your card when they accept, for the rest of the billing
period. If the payment fails, they can't join until you update the card.

When someone leaves, what happens to their seat depends on how you pay:

- **Monthly:** the unused time is credited to your next invoice.
- **Annual:** there is no credit. The seat stays yours until the plan renews, and
  the next person to join takes it for free. The plan renews with a seat for each
  member you have then.

A personal Pro subscription and an organization's Team subscription are billed
separately.

## Monthly and annual billing

An annual plan is paid up front and costs 20% less. It comes to $12 a month for
Pro and $16 per member a month for Team.
Choose how you pay when you choose the plan. **Settings → Billing** shows which
one you have and when it renews.

- **Switch to annual:** it starts right away. You pay for the year, less the
  unused part of the current month, and you see the amount first.
- **Switch to monthly:** it starts when the year ends. Until then, choose
  **Keep annual** to stay as you are, or before you cancel.

Plans renew until you cancel them. Cancelled plans are not refunded. You keep
what you paid for until the month or year ends, and then the workspace has what
Free includes. Your projects aren't deleted.

## Prepaid credit

Prepaid credit pays for what a workspace uses beyond its plan:

| Use          | Price                                       |
| ------------ | ------------------------------------------- |
| AI agent     | What the model's provider charges, plus 20% |
| Compile time | $0.10 an hour                               |
| Storage      | $0.10 per GB for a month, prorated          |

Buy $5 to $5,000 at a time in **Settings → Billing**. Turn on
**Auto-refill** there to buy more when the balance gets low. The same
page lists the credit you bought and any refunds.

Without credit, what goes beyond the plan is refused. Nothing is charged
afterwards.

## AI usage

Each request costs what the model provider charges plus 20%. It uses
the plan's monthly AI credit first, then prepaid credit. AI credit that you
don't use in a month doesn't carry over.

The workspace that a project belongs to pays, whoever asks. In your personal
projects that's you, and in an organization's projects it's the organization.

A request can be refused shortly before the credit runs out, because Texfolia
reserves its highest possible cost before running it. You're charged only for
what the request actually costs.

## Limits

Owners and admins can set a monthly limit for AI and compile time, and a limit
for storage, in **Settings → Usage**. A limit counts what the plan includes as
well as prepaid credit. Set the AI limit to 0 to pause the agent. Leave a limit
blank to remove it.

Months are calendar months in UTC.

## Failed payments

If a renewal fails, the workspace has what Free includes until it's paid, on
monthly and annual plans alike. Nobody can join its organization until then.
Choose **Manage subscription** in **Settings → Billing** to update the payment
method.
