import { createFileRoute, Link } from "@tanstack/react-router";

import { AuthMessages, AuthShell } from "#/components/auth-shell";
import { EmailOtpCodeStep } from "#/components/email-otp-step";

import { EmailStep } from "./-components/email-step";
import { useLogin } from "./-components/use-login";

// oxlint-disable-next-line no-control-regex -- Redirect targets must reject control characters.
const redirectTarget = /^\/(?!\/)[^\u0000-\u0020\\]*$/;

// Always return the keys: the router keeps raw search values a validator omits.
/** Search params shared by the sign-in and sign-up pages. */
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
  const { form, flow, error, retryWait } = login;
  const checkingCode = flow.step === "code";

  return (
    <AuthShell
      title={checkingCode ? "Enter your sign-in code" : "Sign in to Texfolia"}
      description={
        checkingCode
          ? `We sent a 6-digit code to ${flow.email}. It expires in 5 minutes.`
          : undefined
      }
      footer={
        !checkingCode && (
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
        aria-label={checkingCode ? "Enter your sign-in code" : "Sign in"}
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (checkingCode) void login.verifyCode();
          else void form.handleSubmit();
        }}
      >
        <AuthMessages error={error} />
        {retryWait > 0 && (
          <p className="text-muted-foreground text-center text-sm">
            Try again in {retryWait}s.
          </p>
        )}
        {checkingCode ? (
          <EmailOtpCodeStep otp={login} />
        ) : (
          <EmailStep login={login} />
        )}
      </form>
    </AuthShell>
  );
}
