import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { Button } from "@texfolia/ui/components/button";

import { AUTH_EMAIL_CAPTCHA_ACTION } from "#/lib/roles";

export function TurnstileField({
  ref,
  error,
  retryDisabled,
  onVerify,
  onError,
  onRetry,
  messages,
}: {
  ref: React.Ref<TurnstileInstance | null>;
  error: string | null;
  retryDisabled?: boolean;
  onVerify: (token: string) => void;
  onError: (message: string) => void;
  onRetry: () => void;
  messages?: {
    unavailable?: string;
    expired?: string;
    timeout?: string;
    unsupported?: string;
  };
}) {
  const unavailable = () =>
    onError(
      messages?.unavailable ??
        "The security check is unavailable. Try again later.",
    );
  return (
    <>
      <Turnstile
        ref={ref}
        siteKey={import.meta.env.VITE_TURNSTILE_SITE_KEY ?? ""}
        options={{
          action: AUTH_EMAIL_CAPTCHA_ACTION,
          theme: "auto",
          size: "flexible",
        }}
        scriptOptions={{ onError: unavailable }}
        className="w-full"
        onSuccess={onVerify}
        onError={unavailable}
        onExpire={() =>
          onError(
            messages?.expired ??
              "The security check expired. Complete it again.",
          )
        }
        onTimeout={() =>
          onError(
            messages?.timeout ??
              "The security check timed out. Complete it again.",
          )
        }
        onUnsupported={() =>
          onError(
            messages?.unsupported ??
              "The security check does not support this browser. Try another browser.",
          )
        }
      />
      <div
        role="alert"
        aria-atomic="true"
        className="text-destructive text-sm empty:sr-only"
      >
        {error}
      </div>
      {error && (
        <Button
          variant="outline"
          type="button"
          disabled={retryDisabled}
          onClick={onRetry}
        >
          Retry security check
        </Button>
      )}
    </>
  );
}
