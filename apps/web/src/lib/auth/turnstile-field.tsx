import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { Button } from "@texfolia/ui/components/button";
import { cn } from "cn";

import { AUTH_EMAIL_CAPTCHA_ACTION } from "./captcha-action";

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
  // The widget is 65px tall ("flexible" size) and renders only once
  // Cloudflare's script arrives, so its slot is reserved up front. A failure
  // replaces the widget in the same slot instead of adding rows below it.
  return (
    <div className="grid min-h-[65px] w-full">
      <Turnstile
        ref={ref}
        siteKey={import.meta.env.VITE_TURNSTILE_SITE_KEY ?? ""}
        options={{
          action: AUTH_EMAIL_CAPTCHA_ACTION,
          theme: "auto",
          size: "flexible",
        }}
        scriptOptions={{ onError: unavailable }}
        className={cn("w-full [grid-area:1/1]", error && "invisible")}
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
      <div className="flex items-center gap-3 [grid-area:1/1] empty:hidden has-[[role=alert]:empty]:pointer-events-none">
        <div
          role="alert"
          aria-atomic="true"
          className="text-destructive min-w-0 flex-1 text-sm leading-5 empty:sr-only"
        >
          {error}
        </div>
        {error && (
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={retryDisabled}
            onClick={onRetry}
            aria-label="Retry security check"
          >
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}
