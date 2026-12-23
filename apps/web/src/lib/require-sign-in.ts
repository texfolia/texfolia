import { type ParsedLocation, redirect } from "@tanstack/react-router";

/** Sends people who are not signed in to the sign-in page, and back here after. */
export function requireSignIn({
  context,
  location,
}: {
  context: { user: { id: string } | null };
  location: ParsedLocation;
}) {
  if (!context.user)
    throw redirect({ to: "/login", search: { redirectTo: location.href } });
}
