import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_site/privacy")({
  head: () => ({ meta: [{ title: "Privacy Policy | Texfolia" }] }),
  component: () => (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-14 text-sm leading-relaxed">
      <h1>Privacy Policy</h1>
      <p>
        Texfolia stores your account profile, LaTeX source files, and build
        artifacts solely to provide collaborative editing, PDF compilation, and
        the features that you choose to use, such as the agent and Git sync.
      </p>
      <h2>Data we store</h2>
      <ul>
        <li>
          <strong>Account data:</strong> email address, display name, and
          connected accounts, with encrypted tokens for the ones that you use to
          sync.
        </li>
        <li>
          <strong>Sign-in sessions:</strong> the IP address and browser that you
          signed in with.
        </li>
        <li>
          <strong>Project files:</strong> LaTeX sources, figures, comments, and
          compiled PDF artifacts.
        </li>
        <li>
          <strong>Agent chats:</strong> what you ask the agent, its answers, and
          the edits it makes.
        </li>
        <li>
          <strong>Billing:</strong> your plan, seats, and prepaid credit. Stripe
          keeps your card and billing details.
        </li>
        <li>
          <strong>Usage records:</strong> compilation and AI usage metrics for
          billing and rate limiting.
        </li>
      </ul>
      <h2>Who else gets it</h2>
      <p>
        We use a few companies to run Texfolia. Some features send data to
        others when you use them: GitHub and GitLab get the projects that you
        sync, and citation catalogs get the agent’s searches. The{" "}
        <Link to="/security">security page</Link> lists them all.
      </p>
      <h2>Your controls</h2>
      <p>
        You may export your projects, revoke share links, or delete your account
        at any time from <Link to="/settings/account">Settings</Link>.
      </p>
    </div>
  ),
});
