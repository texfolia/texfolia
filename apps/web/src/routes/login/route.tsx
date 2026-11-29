import { createFileRoute, Link } from "@tanstack/react-router";

import { AuthMessages, AuthShell } from "#/components/auth-shell";

import { PasswordStep } from "./-components/password-step";
import { TwoFactorStep } from "./-components/two-factor-step";
import { useLogin } from "./-components/use-login";

// oxlint-disable-next-line no-control-regex -- Redirect targets must reject control characters.
const redirectTarget = /^\/(?!\/)[^\u0000-\u0020\\]*$/;

// Always return the keys: the router keeps raw search values a validator omits.
/** Search params shared by the sign-in, sign-up, and password pages. */
export function authSearch({ redirectTo, error }: Record<string, unknown>): {
  redirectTo?: string;
  error?: string;
} {
  return {
    redirectTo:
      redirectTo === undefined ||
      (typeof redirectTo === "string" && redirectTarget.test(redirectTo))
        ? redirectTo
        : "/projects",
    error: typeof error === "string" ? error : undefined,
  };
}

export const Route = createFileRoute("/login")({
  validateSearch: authSearch,
  head: () => ({ meta: [{ title: "Sign in | Texfolia" }] }),
  component: RouteComponent,
});

function RouteComponent() {
  const { redirectTo = "/projects", error: callbackError } = Route.useSearch();
  const login = useLogin({ redirectTo, failed: !!callbackError });
  const { form, step, twoFactorMode, error, retryWait } = login;

  return (
    <AuthShell
      title={
        step === "password"
          ? "Sign in to Texfolia"
          : "Two-factor authentication"
      }
      description={
        step === "twoFactor" ? (
          <span id="two-factor-help">
            {twoFactorMode === "totp"
              ? "Enter the six-digit code from your authenticator app."
              : "Enter one of your single-use recovery backup codes."}
          </span>
        ) : undefined
      }
      footer={
        step === "password" && (
          <>
            New to Texfolia?{" "}
            <Link to="/sign-up" search={{ redirectTo }}>
              Create an account
            </Link>
          </>
        )
      }
    >
      <form
        id="auth-form"
        tabIndex={-1}
        aria-label="Sign in"
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <AuthMessages error={error} />
        {retryWait > 0 && (
          <p className="text-muted-foreground text-center text-sm">
            Try again in {retryWait}s.
          </p>
        )}
        {step === "password" ? (
          <PasswordStep login={login} redirectTo={redirectTo} />
        ) : (
          <TwoFactorStep login={login} />
        )}
      </form>
    </AuthShell>
  );
}
