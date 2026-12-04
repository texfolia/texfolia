import { useField } from "@formisch/react";
import { Badge } from "@texfolia/ui/components/badge";
import { Button } from "@texfolia/ui/components/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@texfolia/ui/components/field";
import { Input } from "@texfolia/ui/components/input";

import { TurnstileField } from "#/components/turnstile-field";
import { type Login, socialProviders } from "#/routes/login/-hooks/use-login";

function LastUsed() {
  return (
    <Badge
      id="last-used-method"
      variant="secondary"
      className="pointer-events-none absolute -top-2 right-2 z-10 h-4 px-1.5 text-[0.625rem]"
    >
      Last used
    </Badge>
  );
}

export function EmailStep({ login }: { login: Login }) {
  const { form, pending, retryWait, signInWith, captcha, lastUsed } = login;
  const busy = pending !== null;
  const email = useField(form, { path: ["email"] });
  const emailError = email.errors?.[0];
  return (
    <FieldGroup className="gap-2">
      <div className="grid grid-cols-2 gap-2">
        {socialProviders.map(({ id, label }) => (
          <div key={id} className="relative flex">
            {lastUsed === id && <LastUsed />}
            <Button
              onClick={() => void signInWith(id)}
              disabled={busy || retryWait > 0}
              size="lg"
              type="button"
              variant="outline"
              className="h-11 min-w-0 flex-1 gap-2 px-3 motion-reduce:transition-none"
              aria-busy={pending === id}
              aria-describedby={
                lastUsed === id ? "last-used-method" : undefined
              }
            >
              <img
                src={`/auth/${id}.${id === "google" ? "png" : "svg"}`}
                width={20}
                height={20}
                alt=""
                className={`size-5 shrink-0 object-contain ${id === "github" ? "dark:invert" : ""}`}
              />
              {/* The grid is too narrow for the full label, so it is read out instead. */}
              <span className="sr-only">
                {pending === id
                  ? `Connecting to ${label}…`
                  : `Continue with ${label}`}
              </span>
              <span aria-hidden className="truncate">
                {pending === id ? "Connecting…" : label}
              </span>
            </Button>
          </div>
        ))}
      </div>
      <FieldSeparator className="my-4">or</FieldSeparator>
      <FieldGroup className="gap-4">
        <Field data-invalid={!!emailError}>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input
            {...email.props}
            className="h-11"
            type="email"
            aria-invalid={!!emailError}
            aria-describedby={emailError ? "email-error" : undefined}
            disabled={busy}
            autoCapitalize="off"
            autoComplete="email"
            id="email"
            placeholder="you@example.com"
            value={email.input ?? ""}
          />
          {emailError && <FieldError id="email-error">{emailError}</FieldError>}
        </Field>
        <TurnstileField
          {...captcha.field}
          retryDisabled={busy}
          messages={{
            unavailable:
              "The security check is unavailable. Retry it or use another sign-in method.",
            expired:
              "The security check expired. Complete it again before continuing.",
            unsupported:
              "The security check does not support this browser. Try another browser or sign-in method.",
          }}
        />
        <Field className="relative">
          {lastUsed === "email-otp" && <LastUsed />}
          <Button
            className="h-11 motion-reduce:transition-none"
            disabled={
              !!emailError ||
              form.isSubmitting ||
              !captcha.token ||
              busy ||
              retryWait > 0
            }
            aria-busy={pending === "send"}
            aria-describedby={
              lastUsed === "email-otp" ? "last-used-method" : undefined
            }
            size="lg"
            type="submit"
          >
            {pending === "send" ? "Sending code…" : "Continue with email"}
          </Button>
        </Field>
      </FieldGroup>
    </FieldGroup>
  );
}
