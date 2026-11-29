import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { AuthMessages, AuthShell } from "#/components/auth-shell";
import { EmailOtpCodeStep, useEmailOtp } from "#/components/email-otp-step";
import { TurnstileField } from "#/components/turnstile-field";
import { Button } from "#/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";

export function SignUpForm({ redirectTo }: { redirectTo: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const otp = useEmailOtp({ redirectTo, name });
  const { flow, error, retryWait, pending, captcha } = otp;
  const checkingCode = flow.step === "code";
  const busy = pending !== null;

  return (
    <AuthShell
      title={
        checkingCode
          ? "Enter your sign-in code"
          : "Create your Texfolia account"
      }
      description={
        checkingCode
          ? `We sent a 6-digit code to ${flow.email}. It expires in 5 minutes.`
          : undefined
      }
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
        aria-label={
          checkingCode ? "Enter your sign-in code" : "Create an account"
        }
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (checkingCode) void otp.verifyCode();
          else void otp.sendCode(email);
        }}
      >
        <AuthMessages error={error} />
        {retryWait > 0 && (
          <p className="text-muted-foreground text-center text-sm">
            Try again in {retryWait}s.
          </p>
        )}
        {checkingCode ? (
          <EmailOtpCodeStep otp={otp} />
        ) : (
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="sign-up-name">Name</FieldLabel>
              <Input
                id="sign-up-name"
                className="h-11"
                required
                maxLength={100}
                autoComplete="name"
                disabled={busy}
                value={name}
                onChange={(event) => setName(event.target.value)}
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
                disabled={busy}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </Field>
            <TurnstileField {...captcha.field} retryDisabled={busy} />
            <Button
              className="h-11"
              size="lg"
              type="submit"
              disabled={busy || retryWait > 0 || !captcha.token || !name.trim()}
              aria-busy={pending === "send"}
            >
              {pending === "send" ? "Sending code…" : "Continue"}
            </Button>
          </FieldGroup>
        )}
      </form>
    </AuthShell>
  );
}
