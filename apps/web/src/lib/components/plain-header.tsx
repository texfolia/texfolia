import { Link } from "@tanstack/react-router";

import { LogoMark } from "./icons/logo-mark.tsx";

/** The way home, on pages that do without the site's menus. */
export function PlainHeader() {
  return (
    <div className="mx-auto flex h-15 w-full max-w-6xl items-center px-5">
      <Link
        to="/"
        className="inline-flex items-center gap-2 text-[0.9375rem] font-semibold tracking-tight"
      >
        <LogoMark className="size-5" />
        <span>Texfolia</span>
      </Link>
    </div>
  );
}
