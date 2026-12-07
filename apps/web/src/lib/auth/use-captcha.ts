import type { TurnstileInstance } from "@marsidev/react-turnstile";
import { useRef, useState } from "react";

/** A Turnstile token for one auth request. Each token works once. */
export function useCaptcha() {
  const widget = useRef<TurnstileInstance | null>(null);
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);

  return {
    token,
    error,
    headers: { "x-captcha-response": token },
    /** Clears the spent token and asks Turnstile for a new one. */
    reset() {
      setToken("");
      widget.current?.reset();
    },
    field: {
      ref: widget,
      error,
      onVerify(verified: string) {
        setToken(verified);
        setError(null);
      },
      onError(message: string) {
        setToken("");
        setError(message);
      },
      onRetry() {
        // The widget ref exists even when the Turnstile script never loaded.
        if (window.turnstile) widget.current?.reset();
        else window.location.reload();
      },
    },
  };
}

export type Captcha = ReturnType<typeof useCaptcha>;
