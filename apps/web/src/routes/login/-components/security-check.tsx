import { TurnstileField } from "#/components/turnstile-field";
import { Button } from "#/components/ui/button";

import type { Login } from "./use-login";

export function SecurityCheck({ login }: { login: Login }) {
  const { captcha, pending } = login;
  return (
    <TurnstileField
      error={captcha.error}
      retryDisabled={pending !== null}
      onLoad={captcha.load}
      onVerify={(token) => captcha.set({ token })}
      onError={(error) => captcha.set({ error })}
      onRetry={captcha.retry}
      messages={{
        unavailable:
          "The security check is unavailable. Retry it or use another sign-in method.",
        expired:
          "The security check expired. Complete it again before requesting a code.",
        timeout: "The security check timed out. Please retry it.",
        unsupported:
          "The security check does not support this browser. Try another browser or sign-in method.",
      }}
    />
  );
}

export function ResendCode({ login }: { login: Login }) {
  const { form, pending, sendWait, sendCode } = login;
  return (
    <form.Subscribe selector={(state) => !!state.values.emailStep.token}>
      {(hasToken) => (
        <Button
          className="h-11 w-full motion-reduce:transition-none"
          variant="outline"
          size="lg"
          type="button"
          onClick={() => void sendCode()}
          disabled={pending !== null || sendWait > 0 || !hasToken}
          aria-busy={pending === "send"}
        >
          {pending === "send"
            ? "Sending code…"
            : sendWait > 0
              ? `Resend code in ${sendWait}s`
              : "Resend code"}
        </Button>
      )}
    </form.Subscribe>
  );
}
