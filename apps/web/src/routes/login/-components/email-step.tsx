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
import { type Login, socialProviders } from "#/routes/login/-hooks/use-login";

function LastUsed() {
  return <p className="text-muted-foreground text-center text-xs">Last used</p>;
}

export function EmailStep({ login }: { login: Login }) {
  const { form, pending, retryWait, signInWith, captcha, lastUsed } = login;
  const busy = pending !== null;
  return (
    <FieldGroup className="gap-2">
      {socialProviders.map(({ id, label }) => (
        <Field key={id}>
          {lastUsed === id && <LastUsed />}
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
      <FieldSeparator className="my-4">or</FieldSeparator>
      <FieldGroup className="gap-4">
        <form.Field
          name="email"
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
                  autoComplete="email"
                  id={field.name}
                  name={field.name}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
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
        <form.Subscribe
          selector={(state) => ({
            canSubmit: state.canSubmit,
            isSubmitting: state.isSubmitting,
          })}
        >
          {({ canSubmit, isSubmitting }) => (
            <Field>
              {lastUsed === "email-otp" && <LastUsed />}
              <Button
                className="h-11 motion-reduce:transition-none"
                disabled={
                  !canSubmit ||
                  isSubmitting ||
                  !captcha.token ||
                  busy ||
                  retryWait > 0
                }
                aria-busy={pending === "send"}
                size="lg"
                type="submit"
              >
                {pending === "send" ? "Sending code…" : "Continue with email"}
              </Button>
            </Field>
          )}
        </form.Subscribe>
      </FieldGroup>
    </FieldGroup>
  );
}
