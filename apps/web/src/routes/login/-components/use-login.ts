import { revalidateLogic, useForm } from "@tanstack/react-form-start";
import { useEffect, useRef, useState } from "react";

import { useCaptcha } from "#/hooks/use-captcha";
import { authClient } from "#/lib/auth-client";

export const socialProviders = [
  { id: "github", label: "GitHub" },
  { id: "gitlab", label: "GitLab" },
  { id: "google", label: "Google" },
  { id: "microsoft", label: "Microsoft" },
] satisfies {
  id: "github" | "gitlab" | "google" | "microsoft";
  label: string;
}[];

export type SocialProvider = (typeof socialProviders)[number]["id"];
type LoginError = {
  code?: string;
  message?: string;
  status?: number;
};

function loginErrorMessage(
  error: LoginError,
  action: "signIn" | "social" | "passkey" | "twoFactor",
) {
  if (error.status === 429) {
    return "Too many attempts. Wait for the countdown, then try again.";
  }
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "Incorrect email or password.";
    case "EMAIL_NOT_VERIFIED":
      return "Verify your email before signing in. We sent you a new link.";
    case "ACCOUNT_TEMPORARILY_LOCKED":
      return "Too many failed attempts. Your account is temporarily locked. Try again later.";
    case "VERIFICATION_FAILED":
    case "MISSING_RESPONSE":
      return "The security check could not be verified. Complete it again, then retry.";
    case "INVALID_CODE":
      return "That authenticator code is incorrect. Check your app and try again.";
    case "INVALID_BACKUP_CODE":
      return "That backup code is invalid or has already been used.";
    case "INVALID_TWO_FACTOR_COOKIE":
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      return "Your verification session expired. Sign in again.";
    case "AUTH_CANCELLED":
    case "ERROR_CEREMONY_ABORTED":
      return "Passkey sign-in was cancelled.";
  }
  switch (action) {
    case "social":
      return "This sign-in provider is unavailable. Try again or sign in with email.";
    case "passkey":
      return "We couldn't verify your passkey. Try again or use another sign-in method.";
    case "twoFactor":
      return "We couldn't verify your two-factor code right now. Please try again.";
    case "signIn":
      return "We couldn't sign you in right now. Please try again shortly.";
  }
}

/** Signing in with a password, a passkey, or another account. */
export function useLogin({
  redirectTo,
  failed,
}: {
  redirectTo: string;
  /** A provider sent the user back without signing in. */
  failed: boolean;
}) {
  const captcha = useCaptcha();
  const requestInFlight = useRef(false);

  const [step, setStep] = useState<"password" | "twoFactor">("password");
  const [twoFactorMode, setTwoFactorMode] = useState<"totp" | "backup">("totp");
  const [trustDevice, setTrustDevice] = useState(false);
  const [pending, setPending] = useState<
    "signIn" | "passkey" | "twoFactor" | SocialProvider | null
  >(null);
  const [error, setError] = useState<string | null>(
    failed
      ? "Sign-in could not be completed. Try again or sign in with email."
      : null,
  );
  const [retryAfter, setRetryAfter] = useState(0);
  const [now, setNow] = useState(Date.now);
  const retryWait = Math.max(0, Math.ceil((retryAfter - now) / 1000));

  useEffect(() => {
    if (retryWait === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryWait]);

  // Conditional UI: let browsers offer saved passkeys in the email field autofill.
  useEffect(() => {
    if (step !== "password") return;
    if (
      typeof window === "undefined" ||
      typeof PublicKeyCredential === "undefined" ||
      typeof PublicKeyCredential.isConditionalMediationAvailable !== "function"
    ) {
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const available =
          await PublicKeyCredential.isConditionalMediationAvailable();
        if (!available || cancelled) return;
        const result = await authClient.signIn.passkey({ autoFill: true });
        if (!cancelled && result?.data && !result.error) {
          window.location.assign(redirectTo);
        }
      } catch {
        // Conditional mediation is optional; ignore aborts or browser denials.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [step, redirectTo]);

  useEffect(() => {
    if (step !== "twoFactor" || pending !== null) return;
    document
      .getElementById(
        twoFactorMode === "totp"
          ? "twoFactorStep.totp"
          : "twoFactorStep.backupCode",
      )
      ?.focus();
  }, [step, twoFactorMode, pending]);

  function handleResponse({ response }: { response: Response }) {
    if (response.status !== 429) return;
    const header =
      response.headers.get("Retry-After") ??
      response.headers.get("X-Retry-After");
    const seconds = header === null ? NaN : Number(header);
    const deadline = Number.isFinite(seconds)
      ? Date.now() + Math.max(1, seconds) * 1000
      : Date.parse(header ?? "");
    setRetryAfter(
      Number.isFinite(deadline)
        ? Math.max(Date.now() + 1000, deadline)
        : Date.now() + 60_000,
    );
    setNow(Date.now());
  }

  async function runRequest(
    action: NonNullable<typeof pending>,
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

  const form = useForm({
    defaultValues: {
      passwordStep: { email: "", password: "" },
      twoFactorStep: { totp: "", backupCode: "" },
    },
    validationLogic: revalidateLogic({
      mode: "submit",
      modeAfterSubmission: "change",
    }),
    onSubmit: async ({ value }) => {
      if (step === "password") {
        if (!captcha.token) return;
        await runRequest("signIn", async () => {
          try {
            const { data, error } = await authClient.signIn.email({
              email: value.passwordStep.email,
              password: value.passwordStep.password,
              callbackURL: redirectTo,
              fetchOptions: {
                headers: captcha.headers,
                onResponse: handleResponse,
                timeout: 15_000,
              },
            });
            if (error || !data) {
              setError(loginErrorMessage(error ?? {}, "signIn"));
              return;
            }
            if ("twoFactorRedirect" in data && data.twoFactorRedirect) {
              form.resetField("twoFactorStep.totp");
              form.resetField("twoFactorStep.backupCode");
              setTwoFactorMode("totp");
              setStep("twoFactor");
              return;
            }
            window.location.assign(redirectTo);
          } finally {
            captcha.reset();
          }
        });
        return;
      }

      await runRequest("twoFactor", async () => {
        const options = {
          trustDevice,
          fetchOptions: { onResponse: handleResponse, timeout: 15_000 },
        };
        const result =
          twoFactorMode === "totp"
            ? await authClient.twoFactor.verifyTotp({
                code: value.twoFactorStep.totp,
                ...options,
              })
            : await authClient.twoFactor.verifyBackupCode({
                code: value.twoFactorStep.backupCode.trim(),
                ...options,
              });
        if (result.error || !result.data) {
          setError(loginErrorMessage(result.error ?? {}, "twoFactor"));
          return;
        }
        window.location.assign(redirectTo);
      });
    },
  });

  async function signInWith(provider: SocialProvider) {
    await runRequest(provider, async () => {
      const { data, error } = await authClient.signIn.social({
        provider,
        callbackURL: redirectTo,
        errorCallbackURL: `/login?redirectTo=${encodeURIComponent(redirectTo)}`,
        fetchOptions: { onResponse: handleResponse, timeout: 15_000 },
      });
      if (error || !data) setError(loginErrorMessage(error ?? {}, "social"));
    });
  }

  async function signInWithPasskey() {
    if (
      typeof PublicKeyCredential === "undefined" ||
      typeof navigator.credentials?.get !== "function"
    ) {
      setError("Passkeys are not supported in this browser.");
      return;
    }
    await runRequest("passkey", async () => {
      const result = await authClient.signIn.passkey({
        fetchOptions: { onResponse: handleResponse, timeout: 30_000 },
      });
      if (result?.error || !result?.data) {
        setError(loginErrorMessage(result?.error ?? {}, "passkey"));
        return;
      }
      window.location.assign(redirectTo);
    });
  }

  function cancelTwoFactor() {
    setStep("password");
    setError(null);
    setTwoFactorMode("totp");
    form.resetField("passwordStep.password");
    form.resetField("twoFactorStep.totp");
    form.resetField("twoFactorStep.backupCode");
    requestAnimationFrame(() =>
      document.getElementById("passwordStep.password")?.focus(),
    );
  }

  function switchTwoFactorMode(mode: "totp" | "backup") {
    setError(null);
    setTwoFactorMode(mode);
    form.resetField("twoFactorStep.totp");
    form.resetField("twoFactorStep.backupCode");
  }

  return {
    form,
    step,
    twoFactorMode,
    trustDevice,
    setTrustDevice,
    switchTwoFactorMode,
    cancelTwoFactor,
    pending,
    error,
    retryWait,
    signInWith,
    signInWithPasskey,
    captcha,
  };
}

export type Login = ReturnType<typeof useLogin>;
