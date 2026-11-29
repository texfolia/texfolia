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

export const Route = createFileRoute("/forgot-password")({
  validateSearch: authSearch,
  head: () => ({ meta: [{ title: "Reset your password | Texfolia" }] }),
  component: RouteComponent,
});

function RouteComponent() {
  const { redirectTo } = Route.useSearch();
  const captcha = useCaptcha();
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  return (
    <AuthShell
      title="Reset your password"
      description="Enter your account email and we'll send you a link to choose a new password."
      footer={
        <>
          Remembered it?{" "}
          <Link to="/login" search={{ redirectTo }}>
            Back to sign in
          </Link>
        </>
      }
    >
      <form
        id="auth-form"
        tabIndex={-1}
        aria-label="Reset your password"
        className="space-y-5"
        onSubmit={async (event) => {
          event.preventDefault();
          if (pending || !captcha.token) return;
          setPending(true);
          setError(null);
          setStatus("");
          try {
            const result = await authClient.requestPasswordReset({
              email: email.trim(),
              redirectTo: "/reset-password",
              fetchOptions: { headers: captcha.headers, timeout: 15_000 },
            });
            if (result.error) {
              setError(
                result.error.status === 429
                  ? "Too many attempts. Try again in a minute."
                  : "We couldn't send a reset link right now. Please try again shortly.",
              );
            } else {
              setStatus(
                `If an account exists for ${email.trim()}, a reset link is on its way.`,
              );
            }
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
        <AuthMessages error={error} status={status} />
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="forgot-email">Email</FieldLabel>
            <Input
              id="forgot-email"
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
          <TurnstileField {...captcha.field} retryDisabled={pending} />
          <Button
            className="h-11"
            size="lg"
            type="submit"
            disabled={pending || !captcha.token}
            aria-busy={pending}
          >
            {pending ? "Sending link…" : "Send reset link"}
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  );
}
