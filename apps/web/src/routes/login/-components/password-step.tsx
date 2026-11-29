import { IconKey } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { z } from "zod";

import { TurnstileField } from "#/components/turnstile-field";
import { Button } from "#/components/ui/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "#/components/ui/field";
import { Input } from "#/components/ui/input";

import { type Login, socialProviders } from "./use-login";

export function PasswordStep({
  login,
  redirectTo,
}: {
  login: Login;
  redirectTo: string;
}) {
  const { form, pending, retryWait, signInWith, signInWithPasskey, captcha } =
    login;
  const busy = pending !== null;
  return (
    <form.FormGroup name="passwordStep">
      {() => (
        <FieldGroup className="gap-2">
          {socialProviders.map(({ id, label }) => (
            <Field key={id}>
              <Button
                onClick={() => void signInWith(id)}
                disabled={busy || retryWait > 0}
                size="lg"
                type="button"
                variant="outline"
                className="relative h-11 px-10 motion-reduce:transition-none"
                aria-busy={pending === id}
              >
                <img
                  src={`/auth/${id}.${id === "google" ? "png" : "svg"}`}
                  width={20}
                  height={20}
                  alt=""
                  className={`absolute left-3 size-5 object-contain ${id === "github" ? "dark:invert" : ""}`}
                />
                {pending === id
                  ? `Connecting to ${label}…`
                  : `Continue with ${label}`}
              </Button>
            </Field>
          ))}
          <Field>
            <Button
              onClick={() => void signInWithPasskey()}
              disabled={busy || retryWait > 0}
              size="lg"
              type="button"
              variant="outline"
              className="relative h-11 px-10 motion-reduce:transition-none"
              aria-busy={pending === "passkey"}
            >
              <IconKey aria-hidden="true" className="absolute left-3 size-5" />
              {pending === "passkey"
                ? "Waiting for passkey…"
                : "Sign in with a passkey"}
            </Button>
          </Field>
          <FieldSeparator className="my-4">or</FieldSeparator>
          <FieldGroup className="gap-4">
            <form.Field
              name="passwordStep.email"
              validators={{
                onDynamic: z.email("Enter a valid email address."),
              }}
            >
              {(field) => {
                const isInvalid = field.state.meta.errors.length > 0;
                return (
                  <Field data-invalid={isInvalid}>
                    <FieldLabel htmlFor={field.name}>Email</FieldLabel>
                    <Input
                      className="h-11"
                      type="email"
                      aria-invalid={isInvalid}
                      aria-describedby={isInvalid ? "email-error" : undefined}
                      disabled={busy}
                      autoCapitalize="off"
                      autoComplete="username webauthn"
                      id={field.name}
                      name={field.name}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="you@example.com"
                      value={field.state.value}
                    />
                    {isInvalid && (
                      <FieldError
                        id="email-error"
                        errors={field.state.meta.errors}
                      />
                    )}
                  </Field>
                );
              }}
            </form.Field>
            <form.Field
              name="passwordStep.password"
              validators={{
                onDynamic: z.string().min(1, "Enter your password."),
              }}
            >
              {(field) => {
                const isInvalid = field.state.meta.errors.length > 0;
                return (
                  <Field data-invalid={isInvalid}>
                    <div className="flex items-center justify-between">
                      <FieldLabel htmlFor={field.name}>Password</FieldLabel>
                      <Link
                        to="/forgot-password"
                        search={{ redirectTo }}
                        className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
                      >
                        Forgot password?
                      </Link>
                    </div>
                    <Input
                      className="h-11"
                      type="password"
                      aria-invalid={isInvalid}
                      aria-describedby={
                        isInvalid ? "password-error" : undefined
                      }
                      disabled={busy}
                      autoComplete="current-password"
                      id={field.name}
                      name={field.name}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      value={field.state.value}
                    />
                    {isInvalid && (
                      <FieldError
                        id="password-error"
                        errors={field.state.meta.errors}
                      />
                    )}
                  </Field>
                );
              }}
            </form.Field>
            <TurnstileField
              {...captcha.field}
              retryDisabled={busy}
              messages={{
                unavailable:
                  "The security check is unavailable. Retry it or use another sign-in method.",
                expired:
                  "The security check expired. Complete it again before signing in.",
                unsupported:
                  "The security check does not support this browser. Try another browser or sign-in method.",
              }}
            />
            <form.Subscribe
              selector={(state) => ({
                canSubmit: state.canSubmit,
                isSubmitting: state.isSubmitting,
              })}
            >
              {({ canSubmit, isSubmitting }) => (
                <Field>
                  <Button
                    className="h-11 motion-reduce:transition-none"
                    disabled={
                      !canSubmit ||
                      isSubmitting ||
                      !captcha.token ||
                      busy ||
                      retryWait > 0
                    }
                    aria-busy={pending === "signIn"}
                    size="lg"
                    type="submit"
                  >
                    {pending === "signIn" ? "Signing in…" : "Sign in"}
                  </Button>
                </Field>
              )}
            </form.Subscribe>
          </FieldGroup>
        </FieldGroup>
      )}
    </form.FormGroup>
  );
}
