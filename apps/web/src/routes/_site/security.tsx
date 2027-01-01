import { createFileRoute, Link } from "@tanstack/react-router";

const processors = [
  {
    name: "Cloudflare",
    job: "Runs the app, sends its emails, stores project files and PDFs, and runs the AI models that the agent uses",
    place: "<cloudflare-storage-location>",
  },
  {
    name: "<database-host>",
    job: "Hosts the database",
    place: "<database-region>",
  },
  {
    name: "Google Cloud",
    job: "Compiles projects to PDF",
    place: "<compiler-region>",
  },
  {
    name: "Stripe",
    job: "Takes payments and keeps card and billing details",
    place: "<stripe-location>",
  },
];

const advisories =
  "https://github.com/texfolia/texfolia/security/advisories/new";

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
          <strong>Database:</strong> accounts, project settings, comments, chats
          with the agent, and usage records.
        </li>
        <li>
          <strong>File storage:</strong> source files, figures, and compiled
          PDFs.
        </li>
        <li>
          <strong>Live documents:</strong> files that people have open, as they
          type.
        </li>
      </ul>
      <p>The table of companies below says where each of them keeps it.</p>

      <h2>Encryption</h2>
      <ul>
        <li>Connections to Texfolia use HTTPS.</li>
        <li>The database and file storage are encrypted at rest.</li>
        <li>
          The access tokens of connected GitHub and GitLab accounts are
          encrypted again before they are stored.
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
          open it. Share links can be read-only, and you can revoke them.
        </li>
        <li>
          Removing someone also ends their access in editors that are already
          open.
        </li>
        <li>
          Each project compiles apart from other customers’ projects, without
          access to the network or to shell commands.
        </li>
        <li>
          An agent that you connect through the MCP server gets read-only or
          write access, as you choose.
        </li>
      </ul>

      <h2>Companies that handle your data</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-4 font-medium">Company</th>
              <th className="py-2 pr-4 font-medium">What it does</th>
              <th className="py-2 font-medium">Location</th>
            </tr>
          </thead>
          <tbody>
            {processors.map(({ name, job, place }) => (
              <tr key={name} className="border-b align-top">
                <td className="py-2 pr-4">{name}</td>
                <td className="text-muted-foreground py-2 pr-4">{job}</td>
                <td className="text-muted-foreground py-2">{place}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Services that you choose to use</h2>
      <ul>
        <li>
          <strong>GitHub and GitLab:</strong> when you sync a project, its files
          and commits go to the repository that you linked. Commits carry your
          name and email address.
        </li>
        <li>
          <strong>Crossref, arXiv, Semantic Scholar, and Open Library:</strong>{" "}
          when the agent looks up a source, one of them gets its search. That is
          a title, author, topic, DOI, arXiv ID, or ISBN. The agent writes the
          search, so it can contain words from your project. Your name and
          account are not sent.
        </li>
        <li>
          <strong>GitHub, GitLab, Google, and Microsoft:</strong> if you sign in
          with one of them, it knows that you use Texfolia.
        </li>
      </ul>

      <h2>Report a vulnerability</h2>
      <p>
        Please don’t report vulnerabilities in public issues. Report them
        privately <a href={advisories}>on GitHub</a>, with the affected part,
        the steps to reproduce it, and the impact you expect. We aim to
        acknowledge reports within three business days, and keep you informed
        until a fix ships.
      </p>
    </div>
  ),
});
