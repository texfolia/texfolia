import { createFileRoute, Link } from "@tanstack/react-router";

const companies = [
  {
    name: "Cloudflare",
    job: "Runs the app, stores files and live documents, sends emails, and runs the agent’s AI models",
  },
  { name: "Neon", job: "Hosts the database" },
  { name: "Google Cloud", job: "Compiles projects to PDF" },
  {
    name: "Stripe",
    job: "Takes payments, and keeps your name, email, card, billing address, and tax ID",
  },
];

export const Route = createFileRoute("/_site/security")({
  head: () => ({
    meta: [
      { title: "Security | Texfolia" },
      {
        name: "description",
        content:
          "Where Texfolia keeps your projects, how it protects them, and who else handles them.",
      },
    ],
  }),
  component: () => (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-14 text-sm leading-relaxed [&_a]:underline [&_h1]:text-3xl [&_h1]:font-semibold [&_h1]:tracking-[-0.03em] [&_h2]:pt-4 [&_h2]:text-base [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
      <h1>Security</h1>
      <p>
        Where Texfolia keeps your projects, how it protects them, and who else
        handles them. The <Link to="/privacy">privacy policy</Link> covers what
        we collect and why.
      </p>

      <h2>Where your data is</h2>
      <ul>
        <li>
          <strong>Database, on Neon:</strong> accounts, sign-in sessions,
          project and file names, comments, chats with the agent, build logs,
          and usage and billing records.
        </li>
        <li>
          <strong>File storage, on Cloudflare R2:</strong> source files,
          figures, compiled PDFs, other build files, and Git history.
        </li>
        <li>
          <strong>Live documents, on Cloudflare Durable Objects:</strong> the
          text of files that were opened in the editor, with edits that are not
          in file storage yet. Answers from the agent are also kept there for a
          short time, so that you can reconnect to them.
        </li>
      </ul>

      <h2>Encryption</h2>
      <ul>
        <li>
          Neon, R2, and Durable Objects encrypt what they store with AES-256.
        </li>
        <li>
          The access tokens of connected accounts, such as GitHub and GitLab,
          are encrypted again before they are stored.
        </li>
        <li>
          Texfolia has no passwords. Sign-in codes and share links are stored
          only as hashes.
        </li>
      </ul>

      <h2>Access</h2>
      <ul>
        <li>
          Only people in a project’s workspace, and those it is shared with, can
          open it. A share link can allow viewing, reviewing, or editing, and
          you can revoke it.
        </li>
        <li>
          Removing someone also ends their access in editors that are already
          open.
        </li>
        <li>
          TeX runs under a separate system account, without access to the
          network or to shell commands. The compiler wipes its copy of a project
          before that account compiles another one.
        </li>
        <li>
          When an app asks to connect through MCP with write access, you can
          allow it to only read.
        </li>
      </ul>

      <h2>The agent</h2>
      <p>
        The agent uses only models that Cloudflare runs itself. Cloudflare
        states that it{" "}
        <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/">
          does not train AI models on this content
        </a>
        .
      </p>

      <h2>Companies that handle your data</h2>
      <table className="w-full text-left">
        <thead>
          <tr className="border-b">
            <th className="py-2 pr-4 font-medium">Company</th>
            <th className="py-2 font-medium">What it does</th>
          </tr>
        </thead>
        <tbody>
          {companies.map(({ name, job }) => (
            <tr key={name} className="border-b align-top">
              <td className="py-2 pr-4 whitespace-nowrap">{name}</td>
              <td className="text-muted-foreground py-2">{job}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Services that you choose to use</h2>
      <ul>
        <li>
          <strong>GitHub and GitLab:</strong> when you sync a project, its files
          and commits go to the repository that you linked. Commits carry your
          name and email address.
        </li>
        <li>
          <strong>Crossref, arXiv, Semantic Scholar, and Open Library:</strong>{" "}
          when the agent or a connected app looks up a source, one of them gets
          the search. That is a title, author, topic, DOI, arXiv ID, or ISBN.
          The agent writes its own searches, so they can contain words from your
          project. Your name and account are not sent.
        </li>
        <li>
          <strong>GitHub, GitLab, Google, and Microsoft:</strong> if you sign in
          with one of them, it knows that you use Texfolia.
        </li>
      </ul>

      <h2>Report a vulnerability</h2>
      <p>
        Please report vulnerabilities privately{" "}
        <a href="https://github.com/texfolia/texfolia/security/advisories/new">
          on GitHub
        </a>
        . Include the affected part, the steps to reproduce it, and the impact
        you expect. We aim to acknowledge reports within three business days,
        and keep you informed until a fix ships.
      </p>
    </div>
  ),
});
