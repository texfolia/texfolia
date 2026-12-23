import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_site/privacy")({
  head: () => ({ meta: [{ title: "Privacy Policy | Texfolia" }] }),
  component: () => (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-14 text-sm leading-relaxed">
      <h1>Privacy Policy</h1>
      <p>
        Texfolia stores your account profile, LaTeX source files, and build
        artifacts solely to provide collaborative editing and PDF compilation.
      </p>
      <h2>Data we store</h2>
      <ul>
        <li>
          <strong>Account data:</strong> email address, display name, and
          connected OAuth providers.
        </li>
        <li>
          <strong>Project files:</strong> LaTeX sources, figures, comments, and
          compiled PDF artifacts.
        </li>
        <li>
          <strong>Usage records:</strong> compilation and AI usage metrics for
          billing and rate limiting.
        </li>
      </ul>
      <h2>Your controls</h2>
      <p>
        You may export your projects, revoke share links, or delete your account
        at any time from <Link to="/settings/account">Settings</Link>.
      </p>
    </div>
  ),
});
