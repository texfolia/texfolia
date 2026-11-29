import { createFileRoute } from "@tanstack/react-router";

import { LoginPage } from "#/routes/login/-components/login-page";

// oxlint-disable-next-line no-control-regex -- Redirect targets must reject control characters.
const redirectTarget = /^\/(?!\/)[^\u0000-\u0020\\]*$/;

// Always return the keys: the router keeps raw search values a validator omits.
export function authSearch({
  redirectTo,
  error,
  mode,
}: Record<string, unknown>): {
  redirectTo?: string;
  error?: string;
  mode?: "sign-up";
} {
  return {
    redirectTo:
      redirectTo === undefined ||
      (typeof redirectTo === "string" && redirectTarget.test(redirectTo))
        ? redirectTo
        : "/projects",
    error: typeof error === "string" ? error : undefined,
    mode: mode === "sign-up" ? "sign-up" : undefined,
  };
}

export const Route = createFileRoute("/login")({
  validateSearch: authSearch,
  head: ({ match }) => ({
    meta: [
      {
        title:
          match.search.mode === "sign-up"
            ? "Create an account | Texfolia"
            : "Sign in | Texfolia",
      },
    ],
  }),
  component: LoginPage,
});
