export type PolicyText = string | { href: string; label: string };

export type PolicySection = {
  id: string;
  title: string;
  paragraphs: { draft: boolean; content: PolicyText[] }[];
};

export const privacySections: PolicySection[] = [
  {
    id: "operator",
    title: "Operator and contact",
    paragraphs: [
      {
        draft: false,
        content: [
          "Texfolia is an online LaTeX workspace for editing documents, collaborating, compiling PDFs, and using a managed AI agent.",
        ],
      },
      {
        draft: true,
        content: [
          "Add the legal operator name, location, monitored privacy contact, and effective date.",
        ],
      },
    ],
  },
  {
    id: "accounts",
    title: "Accounts and sign-in",
    paragraphs: [
      {
        draft: false,
        content: [
          "Account records include your name, email address, verification status, profile image when supplied, and account timestamps. Connected sign-in providers can supply account identifiers and authentication tokens. Sessions use cookies and can record your IP address, browser information, and an expiry time.",
        ],
      },
      {
        draft: false,
        content: [
          "Sign-in and account-verification messages are sent by email.",
        ],
      },
    ],
  },
  {
    id: "projects",
    title: "Projects and collaboration",
    paragraphs: [
      {
        draft: false,
        content: [
          "Texfolia stores project names, file names, folder structure, saved text, uploaded files, and access permissions. Saved sources are processed to produce PDFs, compilation logs, and generated files. Live collaboration stores synchronized document state and shares presence and cursor information.",
        ],
      },
      {
        draft: false,
        content: [
          "People with project access can see its files and the names, email addresses, and roles shown in the collaboration panel. Personal-project owners manage sharing with existing accounts; organization projects use organization membership for access.",
        ],
      },
    ],
  },
  {
    id: "publishing-and-git",
    title: "Published templates and Git",
    paragraphs: [
      {
        draft: false,
        content: [
          "Publishing a template creates a separate snapshot of saved files for review. Approved public templates appear in the gallery. Approved unlisted templates are accessible to anyone with their URL. Downloads and project copies are independent of the original project.",
        ],
      },
      {
        draft: false,
        content: [
          "Optional Git works through a linked GitHub or GitLab repository and uses your provider credentials. Texfolia keeps a working copy of that repository, including commits not yet pushed. Git commits record author names and email addresses; pushing sends committed files and history to the host. Unlinking discards Texfolia's repository data and keeps current project files. Remote copies follow the host's policies.",
        ],
      },
    ],
  },
  {
    id: "assistant",
    title: "The AI agent",
    paragraphs: [
      {
        draft: false,
        content: [
          "Using the agent sends messages, conversation context, and project content read by its tools through Cloudflare AI Gateway to the selected model service. Tools can read and edit saved text, compile documents, and work with the project's Git repository. File edits are saved and shared with collaborators immediately.",
        ],
      },
      {
        draft: false,
        content: [
          "Chats are saved on the server for each user and project. Saved content includes messages, tool calls and results, and model reasoning when returned. Individual chats can be deleted from chat history. Separate billing records store model usage, costs, timestamps, identifiers, and the original payer.",
        ],
      },
      {
        draft: true,
        content: [
          "Confirm the selected model services' retention and training practices and the final disclosures about AI processing.",
        ],
      },
    ],
  },
  {
    id: "providers",
    title: "Storage, payments, and service records",
    paragraphs: [
      {
        draft: false,
        content: [
          "Account and project metadata use PostgreSQL. Sources, repository snapshots, and generated artifacts use server storage. Cloudflare services provide application hosting, object storage, collaboration, compilation, and email delivery. Stripe processes checkout, payments, invoicing, and automatic tax calculation through Stripe Tax. To calculate and collect applicable sales tax, VAT, or GST/HST, Stripe collects your billing address and, when provided, your business name and tax identification number (such as a VAT or GST/HST ID), and retains invoice and tax records as required for billing and tax compliance. Texfolia stores Stripe customer and subscription identifiers and billing state, not full payment card details or tax IDs.",
        ],
      },
      {
        draft: false,
        content: [
          "Operational logs and traces record requests, errors, compile activity, timing, and outcomes to help operate the service and diagnose failures. AI Gateway usage logs support billing reconciliation; the application disables Gateway request and response payload storage.",
        ],
      },
      {
        draft: true,
        content: [
          "Confirm the production provider list, processing locations, applicable agreements, and disclosures about data sharing.",
        ],
      },
    ],
  },
  {
    id: "browser-storage",
    title: "Cookies and browser storage",
    paragraphs: [
      {
        draft: false,
        content: [
          "Session cookies support sign-in. Your browser also stores appearance and editor preferences, workspace layout, and a local cache of collaborative text for reconnecting and offline edits. Signing out removes your account’s cached collaborative text and workspace layouts from the current browser, along with legacy recovery drafts shared across accounts. This includes edits that have not synchronized. The sign-out dialog warns before discarding these edits. Save them while connected before signing out. Saved documents can be downloaded again after you sign in. Appearance and editor preferences remain in this browser. If cache removal fails, Texfolia shows an error so you can retry or clear Texfolia's site data in your browser.",
        ],
      },
    ],
  },
  {
    id: "deletion",
    title: "Deletion and retention",
    paragraphs: [
      {
        draft: false,
        content: [
          "Deleting a project removes access and starts cleanup of saved sources, collaboration state, repository data, and generated artifacts. Some cleanup runs in background jobs and retries failures. Deleted project metadata and saved chat records can remain in the database. Billing records have a separate lifecycle and survive account or project deletion.",
        ],
      },
      {
        draft: false,
        content: [
          {
            href: "/settings/account",
            label: "Account settings",
          },
          " includes an email-confirmed account deletion flow. Published templates, independent project copies, browser caches, and files already downloaded or pushed to a repository host have separate lifecycles. Removing access does not recall those copies.",
        ],
      },
      {
        draft: true,
        content: [
          "Specify retention periods and deletion handling for accounts, saved chats, deleted metadata, logs, backups, templates, and billing records. Do not assume immediate erasure of every copy.",
        ],
      },
    ],
  },
  {
    id: "privacy-requests",
    title: "Privacy rights and requests",
    paragraphs: [
      {
        draft: true,
        content: [
          "Add applicable privacy rights, the process for access, correction, and deletion requests, identity verification, and the contact responsible for handling requests. Confirm any statements about advertising, selling data, or AI training.",
        ],
      },
    ],
  },
  {
    id: "policy-changes",
    title: "Changes to this policy",
    paragraphs: [
      {
        draft: true,
        content: [
          "Explain how policy changes are dated and communicated, and add the approved disclosures for legal demands and business transfers.",
        ],
      },
    ],
  },
];

export const termsSections: PolicySection[] = [
  {
    id: "service",
    title: "About the service",
    paragraphs: [
      {
        draft: false,
        content: [
          "Texfolia provides an online LaTeX workspace with project storage, compilation, collaboration, optional GitHub and GitLab integration, reviewed templates, and a managed AI agent. Available plans and features are described on the ",
          {
            href: "/pricing",
            label: "pricing page",
          },
          ".",
        ],
      },
      {
        draft: true,
        content: [
          "Identify the legal operator, contact details, effective date, and how users accept the final terms.",
        ],
      },
    ],
  },
  {
    id: "accounts-and-use",
    title: "Accounts and acceptable use",
    paragraphs: [
      {
        draft: true,
        content: [
          "Define eligibility and age requirements, account responsibilities, prohibited uses, abuse handling, and the process for content or copyright complaints.",
        ],
      },
    ],
  },
  {
    id: "content-and-sharing",
    title: "Your content and shared projects",
    paragraphs: [
      {
        draft: false,
        content: [
          "Personal-project owners manage view and edit access for existing Texfolia accounts. Organization projects use organization membership. People with access can read and download project files; editors can change saved content. Removing access does not remove copies already downloaded or saved elsewhere.",
        ],
      },
      {
        draft: true,
        content: [
          "Add content ownership wording and the permission Texfolia needs to store, process, compile, share, and publish content. Define responsibility for uploaded and shared material.",
        ],
      },
    ],
  },
  {
    id: "templates",
    title: "Templates and licenses",
    paragraphs: [
      {
        draft: false,
        content: [
          "Publishing creates a separate snapshot of saved project files. Submissions require confirmation of redistribution rights under the selected license and review before public access. Approved unlisted templates can be accessed by anyone with their URL. The displayed license applies to the source distribution. Downloads and project copies do not track later changes to the original project.",
        ],
      },
      {
        draft: true,
        content: [
          "Complete the terms for publishing, moderation, license compliance, and removal requests.",
        ],
      },
    ],
  },
  {
    id: "billing",
    title: "Subscriptions and AI billing",
    paragraphs: [
      {
        draft: false,
        content: [
          "Stripe handles subscription checkout. Managed AI usage is billed separately from the plan price and compile allowances, using the model request cost reported by Cloudflare AI Gateway plus 20%. Failed or stopped agent runs can still include billable requests, and usage reporting can finish after a run ends. Runs retain their original payer.",
        ],
      },
      {
        draft: false,
        content: [
          "AI spending limits apply per user and UTC calendar month. Setting the limit to $0 pauses new AI usage. A request can be refused before the displayed limit is reached when its estimated maximum cost does not fit the remaining budget.",
        ],
      },
      {
        draft: false,
        content: [
          "All plan prices, seat charges, and AI usage rates are stated in US dollars (USD) and exclude applicable taxes. Where required, Stripe Tax calculates and adds applicable sales tax, VAT, or GST/HST at checkout and on recurring subscription, seat-change, and metered AI invoices based on your billing address and tax status. AI monthly spend caps apply to pre-tax usage only, so invoiced totals may exceed the configured cap once applicable taxes are added. Business customers can provide a valid tax identification number at checkout or in the Stripe billing portal to apply reverse-charge or exemption rules where supported; you are responsible for keeping your billing address and tax information accurate.",
        ],
      },
      {
        draft: true,
        content: [
          "Approve renewal, cancellation, refunds, failed payments, plan changes, and the process for billing errors and disputes.",
        ],
      },
    ],
  },
  {
    id: "fair-use",
    title: "Fair use",
    paragraphs: [
      {
        draft: false,
        content: [
          "Your project's workspace plan sets its per-file upload limit, total source storage per project, and collaborator limit. Collaborators are signed-in accounts with direct or share-link access, excluding the project owner. See ",
          {
            href: "/pricing",
            label: "current plan limits",
          },
          ".",
        ],
      },
      {
        draft: false,
        content: [
          "Fair use applies to compilation on all plans. Only one compile can run per project at a time. Compile timeouts and request rate limits depend on your plan. To keep Texfolia fast and available for everyone, sustained heavy compilation may be temporarily slowed or paused. You can try again after a short wait; access recovers automatically as recent activity decreases.",
        ],
      },
    ],
  },
  {
    id: "assistant",
    title: "Using the agent",
    paragraphs: [
      {
        draft: false,
        content: [
          "The agent sends conversation context and project content read by its tools to the selected model service through Cloudflare AI Gateway. File edits are saved immediately and shared with collaborators. Chats are saved for each user and project. The",
          " ",
          {
            href: "/privacy",
            label: "privacy template",
          },
          " describes the current data handling.",
        ],
      },
      {
        draft: true,
        content: [
          "Set out responsibility for AI output, review of generated changes, applicable provider conditions, and any approved limitations.",
        ],
      },
    ],
  },
  {
    id: "exports-and-deletion",
    title: "Exports and deletion",
    paragraphs: [
      {
        draft: false,
        content: [
          "Project export downloads a ZIP of current saved sources, with generated files optional when a build exists. Optional Git commits keep versions in a linked GitHub or GitLab repository once pushed. Project deletion removes access and starts server cleanup, with some work handled by background jobs. Account deletion is available through an email-confirmed flow in",
          " ",
          {
            href: "/settings/account",
            label: "account settings",
          },
          ".",
        ],
      },
      {
        draft: true,
        content: [
          "Complete retention and deletion terms, including the handling of saved chats, templates, independent copies, and billing records.",
        ],
      },
    ],
  },
  {
    id: "termination",
    title: "Suspension and termination",
    paragraphs: [
      {
        draft: true,
        content: [
          "Define when access may be suspended or terminated, how users are notified, and how account closure affects subscriptions and access to content.",
        ],
      },
    ],
  },
  {
    id: "legal-terms",
    title: "Availability, liability, and disputes",
    paragraphs: [
      {
        draft: true,
        content: [
          "Add approved availability and warranty language, liability terms, governing law, and dispute handling. No jurisdiction or liability limit has been selected for this template.",
        ],
      },
    ],
  },
  {
    id: "terms-changes",
    title: "Changes and contact",
    paragraphs: [
      {
        draft: true,
        content: [
          "Explain how changes to the service and terms are communicated, and add a monitored support contact.",
        ],
      },
    ],
  },
];
