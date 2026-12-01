import { handleSubmit, useField, useForm } from "@formisch/react";
import { Link } from "@tanstack/react-router";
import * as v from "valibot";

import { AuthMessages, AuthShell } from "#/components/auth-shell";
import { EmailOtpCodeStep, useEmailOtp } from "#/components/email-otp-step";
import { TurnstileField } from "#/components/turnstile-field";
import { Button } from "#/components/ui/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { emailSchema } from "#/routes/login/-hooks/use-login";

const signUpSchema = v.object({
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
  email: emailSchema,
});

export function SignUpForm({ redirectTo }: { redirectTo: string }) {
  const form = useForm({
    schema: signUpSchema,
    initialInput: { name: "", email: "" },
  });
  const name = useField(form, { path: ["name"] });
  const email = useField(form, { path: ["email"] });
  const otp = useEmailOtp({ redirectTo, name: name.input?.trim() ?? "" });
  const sendCode = handleSubmit(form, (output) => otp.sendCode(output.email));
  const emailError = email.errors?.[0];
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
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (checkingCode) void otp.verifyCode();
          else void sendCode();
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
                {...name.props}
                value={name.input ?? ""}
              />
            </Field>
            <Field data-invalid={!!emailError}>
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
                aria-invalid={!!emailError}
                aria-describedby={
                  emailError ? "sign-up-email-error" : undefined
                }
                {...email.props}
                value={email.input ?? ""}
              />
              {emailError && (
                <FieldError id="sign-up-email-error">{emailError}</FieldError>
              )}
            </Field>
            <TurnstileField {...captcha.field} retryDisabled={busy} />
            <Button
              className="h-11"
              size="lg"
              type="submit"
              disabled={
                busy || retryWait > 0 || !captcha.token || !name.input?.trim()
              }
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
