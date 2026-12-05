import { IconArrowLeft } from "@tabler/icons-react";
import { Button } from "@texfolia/ui/components/button";
import { Field, FieldGroup, FieldLabel } from "@texfolia/ui/components/field";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@texfolia/ui/components/input-otp";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { useEffect, useRef, useState } from "react";

import { TurnstileField } from "#/components/turnstile-field";
import { type Captcha, useCaptcha } from "#/hooks/use-captcha";
import { authClient } from "#/lib/auth-client";

export type EmailOtpFlow = { step: "email" } | { step: "code"; email: string };

type OtpAction = "send" | "verify" | "resend";

type OtpError = {
  code?: string;
  status?: number;
};

function otpErrorMessage(error: OtpError) {
  if (error.status === 429) {
    return "Too many attempts. Wait for the countdown, then try again.";
  }
  switch (error.code) {
    case "INVALID_OTP":
      return "That code is incorrect. Check the email and try again.";
    case "OTP_EXPIRED":
      return "That code has expired. Request a new one.";
    case "TOO_MANY_ATTEMPTS":
      return "Too many incorrect codes. Request a new one.";
    case "INVALID_EMAIL":
      return "Enter a valid email address.";
    case "VERIFICATION_FAILED":
    case "MISSING_RESPONSE":
      return "The security check could not be verified. Complete it again, then retry.";
  }
  return "We couldn't sign you in right now. Please try again shortly.";
}

function retryDeadline(response: Response) {
  if (response.status !== 429) return null;
  const header =
    response.headers.get("Retry-After") ??
    response.headers.get("X-Retry-After");
  const seconds = header === null ? Number.NaN : Number(header);
  const deadline = Number.isFinite(seconds)
    ? Date.now() + Math.max(1, seconds) * 1000
    : Date.parse(header ?? "");
  return Number.isFinite(deadline)
    ? Math.max(Date.now() + 1000, deadline)
    : Date.now() + 60_000;
}

/** Email then one-time code. */
export function useEmailOtp<Extra extends string = never>({
  redirectTo,
  initialError = null,
}: {
  redirectTo: string;
  initialError?: string | null;
}) {
  const captcha = useCaptcha();
  const requestInFlight = useRef(false);
  const [flow, setFlow] = useState<EmailOtpFlow>({ step: "email" });
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<OtpAction | Extra | null>(null);
  const [error, setError] = useState<string | null>(initialError);
  const [retryAfter, setRetryAfter] = useState(0);
  const [now, setNow] = useState(Date.now);
  const retryWait = Math.max(0, Math.ceil((retryAfter - now) / 1000));

  useEffect(() => {
    if (retryWait === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryWait]);

  function onResponse({ response }: { response: Response }) {
    const deadline = retryDeadline(response);
    if (deadline === null) return;
    setRetryAfter(deadline);
    setNow(Date.now());
  }

  async function runRequest(
    action: OtpAction | Extra,
    request: () => Promise<void>,
  ) {
    if (requestInFlight.current || Date.now() < retryAfter) return;
    requestInFlight.current = true;
    setPending(action);
    setError(null);
    try {
      await request();
    } catch {
      setError(
        "We couldn't connect to sign-in. Check your connection and try again.",
      );
    } finally {
      requestInFlight.current = false;
      setPending(null);
    }
  }

  async function requestCode(action: "send" | "resend", email: string) {
    const trimmed = email.trim();
    if (!captcha.token || !trimmed) return;
    await runRequest(action, async () => {
      try {
        const result = await authClient.emailOtp.sendVerificationOtp({
          email: trimmed,
          type: "sign-in",
          fetchOptions: {
            headers: captcha.headers,
            onResponse,
            timeout: 15_000,
          },
        });
        if (result.error) {
          setError(otpErrorMessage(result.error));
          return;
        }
        setCode("");
        setFlow({ step: "code", email: trimmed });
      } finally {
        captcha.reset();
      }
    });
  }

  const sendCode = (email: string) => requestCode("send", email);

  async function resendCode() {
    if (flow.step === "code") await requestCode("resend", flow.email);
  }

  async function verifyCode() {
    if (flow.step !== "code" || code.length !== 6) return;
    const email = flow.email;
    await runRequest("verify", async () => {
      const result = await authClient.signIn.emailOtp({
        email,
        otp: code,
        fetchOptions: { onResponse, timeout: 15_000 },
      });
      if (result.error || !result.data) {
        setError(otpErrorMessage(result.error ?? {}));
        return;
      }
      // Signing in for an MCP client continues its OAuth request instead;
      // the auth client already follows that redirect.
      if ("redirect" in result.data && result.data.redirect) return;
      window.location.assign(redirectTo);
    });
  }

  function changeEmail() {
    setFlow({ step: "email" });
    setCode("");
    setError(null);
  }

  return {
    flow,
    code,
    setCode,
    pending,
    error,
    setError,
    retryWait,
    captcha,
    onResponse,
    runRequest,
    sendCode,
    resendCode,
    verifyCode,
    changeEmail,
  };
}

export type EmailOtpCodeStepProps = {
  code: string;
  setCode: (value: string) => void;
  pending: string | null;
  retryWait: number;
  captcha: Captcha;
  resendCode: () => Promise<void>;
  changeEmail: () => void;
};

export function EmailOtpCodeStep({ otp }: { otp: EmailOtpCodeStepProps }) {
  const { code, setCode, pending, retryWait, captcha } = otp;
  const busy = pending !== null;
  const inputId = "email-otp-code";

  useEffect(() => {
    document.getElementById(inputId)?.focus();
  }, []);

  return (
    <FieldGroup className="gap-4">
      <Button
        type="button"
        disabled={busy}
        onClick={otp.changeEmail}
        size="sm"
        variant="ghost"
      >
        <IconArrowLeft />
        Use a different email
      </Button>
      <Field>
        <FieldLabel htmlFor={inputId}>Sign-in code</FieldLabel>
        <InputOTP
          id={inputId}
          name="otp"
          maxLength={6}
          pattern={REGEXP_ONLY_DIGITS}
          value={code}
          disabled={busy}
          onChange={setCode}
          containerClassName="justify-center"
        >
          <InputOTPGroup>
            {Array.from({ length: 6 }, (_, index) => (
              <InputOTPSlot
                key={index}
                index={index}
                className="size-11 text-base"
              />
            ))}
          </InputOTPGroup>
        </InputOTP>
      </Field>
      <Button
        className="h-11"
        size="lg"
        type="submit"
        disabled={busy || retryWait > 0 || code.length !== 6}
        aria-busy={pending === "verify"}
      >
        {pending === "verify" ? "Verifying…" : "Verify"}
      </Button>
      <TurnstileField
        {...captcha.field}
        retryDisabled={busy}
        messages={{
          unavailable:
            "The security check is unavailable. Retry it before requesting a new code.",
          expired:
            "The security check expired. Complete it again before requesting a new code.",
          unsupported:
            "The security check does not support this browser. Try another browser.",
        }}
      />
      <Button
        type="button"
        variant="outline"
        className="h-11"
        size="lg"
        disabled={busy || retryWait > 0 || !captcha.token}
        aria-busy={pending === "resend"}
        onClick={() => void otp.resendCode()}
      >
        {pending === "resend" ? "Sending code…" : "Resend code"}
      </Button>
    </FieldGroup>
  );
}
