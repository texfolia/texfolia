import { type ParsedLocation, redirect } from "@tanstack/react-router";

/** Sends people who are not signed in to the sign-in page, and back here after. */
export function requireSignIn<User>({
  context: { user },
  location,
}: {
  context: { user: User | null };
  location: ParsedLocation;
}) {
  if (!user)
    throw redirect({ to: "/login", search: { redirectTo: location.href } });
  return { user };
}
