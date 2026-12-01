import { getRouteApi, Link } from "@tanstack/react-router";

import { AuthMessages, AuthShell } from "#/components/auth-shell";
import { EmailOtpCodeStep } from "#/components/email-otp-step";
import { useLogin } from "#/routes/login/-hooks/use-login";

import { EmailStep } from "./email-step";
import { SignUpForm } from "./sign-up-form";

const route = getRouteApi("/login");

export function LoginPage() {
  const { redirectTo = "/projects", error, mode } = route.useSearch();
  return mode === "sign-up" ? (
    <SignUpForm redirectTo={redirectTo} />
  ) : (
    <SignInForm redirectTo={redirectTo} failed={!!error} />
  );
}

function SignInForm({
  redirectTo,
  failed,
}: {
  redirectTo: string;
  failed: boolean;
}) {
  const login = useLogin({ redirectTo, failed });
  const { flow, error, retryWait } = login;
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
            <Link to="/login" search={{ redirectTo, mode: "sign-up" }}>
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
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (checkingCode) void login.verifyCode();
          else void login.submitEmail();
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
