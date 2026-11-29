import { useRef, useState } from "react";
import type { BoundTurnstileObject } from "react-turnstile";

/** A Turnstile token for one auth request. Each token works once. */
export function useCaptcha() {
  const widget = useRef<BoundTurnstileObject | null>(null);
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
      error,
      onLoad(loaded: BoundTurnstileObject) {
        widget.current = loaded;
      },
      onVerify(verified: string) {
        setToken(verified);
        setError(null);
      },
      onError(message: string) {
        setToken("");
        setError(message);
      },
      onRetry() {
        if (widget.current) widget.current.reset();
        else window.location.reload();
      },
    },
  };
}

export type Captcha = ReturnType<typeof useCaptcha>;
