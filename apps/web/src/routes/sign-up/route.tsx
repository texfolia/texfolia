import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";

import { AuthMessages, AuthShell } from "#/components/auth-shell";
import { TurnstileField } from "#/components/turnstile-field";
import { Button } from "#/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { useCaptcha } from "#/hooks/use-captcha";
import { authClient } from "#/lib/auth-client";

import { authSearch } from "../login/route";

export const Route = createFileRoute("/sign-up")({
  validateSearch: authSearch,
  head: () => ({ meta: [{ title: "Create an account | Texfolia" }] }),
  component: RouteComponent,
});

function signUpErrorMessage(error: { code?: string; status?: number }) {
  if (error.status === 429) return "Too many attempts. Try again in a minute.";
  switch (error.code) {
    case "PASSWORD_TOO_SHORT":
      return "Use a password with at least 8 characters.";
    case "PASSWORD_TOO_LONG":
      return "Use a password with at most 128 characters.";
    case "INVALID_EMAIL":
      return "Enter a valid email address.";
    case "VERIFICATION_FAILED":
    case "MISSING_RESPONSE":
      return "The security check could not be verified. Complete it again, then retry.";
  }
  return "We couldn't create your account right now. Please try again shortly.";
}

function RouteComponent() {
  const { redirectTo = "/projects" } = Route.useSearch();
  const captcha = useCaptcha();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState("");

  if (sentTo) {
    return (
      <AuthShell
        title="Check your email"
        description={`We sent a verification link to ${sentTo}. Open it to finish creating your account.`}
        footer={
          <>
            Already verified?{" "}
            <Link to="/login" search={{ redirectTo }}>
              Sign in
            </Link>
          </>
        }
      />
    );
  }

  return (
    <AuthShell
      title="Create your Texfolia account"
      footer={
        <>
          Already have an account?{" "}
          <Link to="/login" search={{ redirectTo }}>
            Sign in
          </Link>
        </>
      }
    >
      <form
        id="auth-form"
        tabIndex={-1}
        aria-label="Create an account"
        className="space-y-5"
        onSubmit={async (event) => {
          event.preventDefault();
          if (pending || !captcha.token) return;
          setPending(true);
          setError(null);
          try {
            const result = await authClient.signUp.email({
              name: name.trim(),
              email: email.trim(),
              password,
              callbackURL: redirectTo,
              fetchOptions: { headers: captcha.headers, timeout: 15_000 },
            });
            if (result.error) setError(signUpErrorMessage(result.error));
            else setSentTo(email.trim());
          } catch {
            setError(
              "We couldn't connect. Check your connection and try again.",
            );
          } finally {
            captcha.reset();
            setPending(false);
          }
        }}
      >
        <AuthMessages error={error} />
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="sign-up-name">Name</FieldLabel>
            <Input
              id="sign-up-name"
              className="h-11"
              required
              maxLength={100}
              autoComplete="name"
              disabled={pending}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sign-up-email">Email</FieldLabel>
            <Input
              id="sign-up-email"
              className="h-11"
              type="email"
              required
              autoCapitalize="off"
              autoComplete="email"
              placeholder="you@example.com"
              disabled={pending}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="sign-up-password">Password</FieldLabel>
            <Input
              id="sign-up-password"
              className="h-11"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              aria-describedby="sign-up-password-help"
              disabled={pending}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p
              id="sign-up-password-help"
              className="text-muted-foreground text-sm"
            >
              At least 8 characters.
            </p>
          </Field>
          <TurnstileField {...captcha.field} retryDisabled={pending} />
          <Button
            className="h-11"
            size="lg"
            type="submit"
            disabled={pending || !captcha.token}
            aria-busy={pending}
          >
            {pending ? "Creating account…" : "Create account"}
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  );
}
