import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";

import { AuthMessages, AuthShell } from "#/components/auth-shell";
import { Button } from "#/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { authClient } from "#/lib/auth-client";

export const Route = createFileRoute("/reset-password")({
  validateSearch: ({ token, error }: Record<string, unknown>) => ({
    token: typeof token === "string" ? token : undefined,
    error: typeof error === "string" ? error : undefined,
  }),
  head: () => ({ meta: [{ title: "Choose a new password | Texfolia" }] }),
  component: RouteComponent,
});

function RouteComponent() {
  const { token, error: linkError } = Route.useSearch();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (!token || linkError) {
    return (
      <AuthShell
        title="This link no longer works"
        description="Password reset links expire after 1 hour and work once. Request a new one."
        footer={<Link to="/forgot-password">Request a new link</Link>}
      />
    );
  }

  if (done) {
    return (
      <AuthShell
        title="Password updated"
        description="Your password has been changed and other sessions were signed out."
        footer={<Link to="/login">Sign in</Link>}
      />
    );
  }

  return (
    <AuthShell title="Choose a new password">
      <form
        id="auth-form"
        tabIndex={-1}
        aria-label="Choose a new password"
        className="space-y-5"
        onSubmit={async (event) => {
          event.preventDefault();
          if (pending) return;
          setPending(true);
          setError(null);
          try {
            const result = await authClient.resetPassword({
              newPassword: password,
              token,
            });
            if (!result.error) setDone(true);
            else if (result.error.code === "INVALID_TOKEN")
              setError("This link has expired. Request a new one.");
            else if (result.error.code === "PASSWORD_TOO_SHORT")
              setError("Use a password with at least 8 characters.");
            else
              setError(
                "We couldn't update your password right now. Please try again.",
              );
          } catch {
            setError(
              "We couldn't connect. Check your connection and try again.",
            );
          } finally {
            setPending(false);
          }
        }}
      >
        <AuthMessages error={error} />
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor="new-password">New password</FieldLabel>
            <Input
              id="new-password"
              className="h-11"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              disabled={pending}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button
            className="h-11"
            size="lg"
            type="submit"
            disabled={pending}
            aria-busy={pending}
          >
            {pending ? "Saving…" : "Update password"}
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  );
}
