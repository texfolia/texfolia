import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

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
      <div className="text-muted-foreground mx-auto grid max-w-7xl gap-10 px-6 pt-12 pb-10 text-sm sm:px-8 md:grid-cols-[minmax(0,1fr)_auto] md:gap-16">
        <div className="flex flex-col gap-2">
          <Link
            to="/"
            className="text-foreground font-heading w-fit rounded-sm text-xl font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
          >
            Texfolia.
          </Link>
          <p>The LaTeX workspace for teams and agents.</p>
        </div>
        <nav
          aria-label="Footer"
          className="[&_a:hover]:text-foreground grid grid-cols-2 gap-x-12 gap-y-8 sm:grid-cols-3 [&_a]:rounded-sm [&_a]:underline-offset-4 [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-4 [&_a:focus-visible]:outline-current [&_a:hover]:underline"
        >
          <Column title="Product">
            <li>
              <Link to="/templates">Templates</Link>
            </li>
            <li>
              <Link to="/pricing">Pricing</Link>
            </li>
            <li>
              <Link to="/login">Sign in</Link>
            </li>
          </Column>
          <Column title="Resources">
            <li>
              <a href="https://docs.texfolia.com">Documentation</a>
            </li>
            <li>
              <a href="https://docs.texfolia.com/mcp/">MCP server</a>
            </li>
            <li>
              <Link to="/skills">Agent skills</Link>
            </li>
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
          <Column title="Legal">
            <li>
              <Link to="/privacy">Privacy</Link>
            </li>
            <li>
              <Link to="/terms">Terms</Link>
            </li>
          </Column>
        </nav>
        <p className="border-t pt-6 text-xs md:col-span-2">
          © {new Date().getFullYear()} Texfolia
        </p>
      </div>
    </footer>
  );
}
