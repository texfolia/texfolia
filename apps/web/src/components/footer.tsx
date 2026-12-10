import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { docsUrl, productLinks } from "./marketing-links";

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-foreground text-sm font-medium">{title}</h2>
      <ul className="flex flex-col gap-2.5">{children}</ul>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="mt-auto border-t">
      <div className="text-muted-foreground mx-auto grid max-w-7xl gap-10 px-6 pt-12 pb-10 text-sm sm:px-8 xl:grid-cols-[12rem_minmax(0,1fr)] xl:gap-12">
        <div className="flex flex-col gap-2">
          <Link
            to="/"
            className="text-foreground font-heading w-fit rounded-sm text-xl font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
          >
            Texfolia.
          </Link>
          <p>The LaTeX workspace for teams and agents.</p>
          <Link
            to="/login"
            className="hover:text-foreground mt-1 w-fit rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4"
          >
            Sign in
          </Link>
        </div>
        <nav
          aria-label="Footer"
          className="[&_a:hover]:text-foreground grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-5 [&_a]:rounded-sm [&_a]:underline-offset-4 [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-4 [&_a:focus-visible]:outline-current [&_a:hover]:underline"
        >
          <Column title="Features">
            <li>
              <Link to="/" hash="write">
                Real-time collaboration
              </Link>
            </li>
            <li>
              <Link to="/" hash="agents">
                AI agent
              </Link>
            </li>
            <li>
              <Link to="/" hash="teams">
                Organization projects
              </Link>
            </li>
          </Column>
          <Column title="Products">
            {productLinks.map(({ to, label }) => (
              <li key={to}>
                <Link to={to}>{label}</Link>
              </li>
            ))}
          </Column>
          <Column title="Company">
            <li>
              <Link to="/open-source">Open source</Link>
            </li>
            <li>
              <Link to="/brand">Brand</Link>
            </li>
            <li>
              <a href="https://github.com/texfolia/texfolia">GitHub</a>
            </li>
          </Column>
          <Column title="Resources">
            <li>
              <Link to="/pricing">Pricing</Link>
            </li>
            <li>
              <Link to="/templates">Templates</Link>
            </li>
            <li>
              <a href={docsUrl}>Documentation</a>
            </li>
            <li>
              <a href="https://docs.texfolia.com/mcp/">MCP server</a>
            </li>
            <li>
              <Link to="/skills">Agent skills</Link>
            </li>
          </Column>
          <Column title="Legal">
            <li>
              <Link to="/terms">Terms</Link>
            </li>
            <li>
              <Link to="/privacy">Privacy</Link>
            </li>
          </Column>
        </nav>
        <p className="border-t pt-6 text-xs xl:col-span-2">
          © {new Date().getFullYear()} Texfolia
        </p>
      </div>
    </footer>
  );
}
