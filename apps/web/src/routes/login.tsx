import { createFileRoute } from "@tanstack/react-router";

import { SignInPage } from "#/lib/auth/sign-in-page";
import { authSearch } from "#/lib/auth/sign-in-search";

export const Route = createFileRoute("/login")({
  validateSearch: authSearch,
  head: () => ({ meta: [{ title: "Sign in | Texfolia" }] }),
  component: LoginPage,
});

function LoginPage() {
  const { redirectTo = "/projects", error } = Route.useSearch();
  return <SignInPage redirectTo={redirectTo} failed={!!error} />;
}
