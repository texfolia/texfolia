import { Turnstile, type BoundTurnstileObject } from "react-turnstile";

import { Button } from "#/components/ui/button";
import { AUTH_EMAIL_CAPTCHA_ACTION } from "#/lib/auth/roles";

export function TurnstileField({
  error,
  retryDisabled,
  onLoad,
  onVerify,
  onError,
  onRetry,
  messages,
}: {
  error: string | null;
  retryDisabled?: boolean;
  onLoad: (widget: BoundTurnstileObject) => void;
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
  return (
    <>
      <Turnstile
        action={AUTH_EMAIL_CAPTCHA_ACTION}
        sitekey={import.meta.env.VITE_TURNSTILE_SITE_KEY ?? ""}
        theme="auto"
        size="flexible"
        className="w-full"
        onLoad={(_id, widget) => onLoad(widget)}
        onVerify={onVerify}
        onError={() =>
          onError(
            messages?.unavailable ??
              "The security check is unavailable. Try again later.",
          )
        }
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
