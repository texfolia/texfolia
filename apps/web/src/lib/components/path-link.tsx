import { Link, type LinkComponentProps } from "@tanstack/react-router";

const activeOptions = { exact: true, includeHash: true };

/** A link whose address comes from data: a path of the app or another site. */
export function PathLink({
  href,
  ...props
}: Omit<LinkComponentProps, "to" | "href"> & { href: string }) {
  // The router reads `href` as a path of the app.
  const address = { [URL.canParse(href) ? "to" : "href"]: href };
  return <Link activeOptions={activeOptions} {...address} {...props} />;
}
