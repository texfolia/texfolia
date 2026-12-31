import { Link } from "@tanstack/react-router";

import { Logo } from "./logo.tsx";

/** The way home, on pages that do without the site's menus. */
export function PlainHeader() {
  return (
    <div className="mx-auto flex h-15 w-full max-w-6xl items-center px-5">
      <Link to="/" className="inline-flex items-center">
        <Logo />
      </Link>
    </div>
  );
}
