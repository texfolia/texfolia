import { handleSubmit, useField, useForm } from "@formisch/react";
import { IconArrowLeft } from "@tabler/icons-react";
import { createFileRoute } from "@tanstack/react-router";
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
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@texfolia/ui/components/input-otp";
import { toast } from "@texfolia/ui/components/toast";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { useEffect, useMemo, useRef, useState } from "react";
import * as v from "valibot";

import { AuthShell } from "#/components/auth-shell";
import { TurnstileField } from "#/components/turnstile-field";
import { useCaptcha } from "#/hooks/use-captcha";
import { authClient } from "#/lib/auth-client";

// oxlint-disable-next-line no-control-regex -- Redirect targets must reject control characters.
const redirectTarget = /^\/(?!\/)[^\u0000- \\]*$/;

// Always return the keys: the router keeps raw search values a validator omits.
export function authSearch({ redirectTo, error }: Record<string, unknown>): {
  redirectTo?: string;
  error?: string;
} {
  return {
    redirectTo:
      redirectTo === undefined ||
      (typeof redirectTo === "string" && redirectTarget.test(redirectTo))
        ? redirectTo
        : "/projects",
    error: typeof error === "string" ? error : undefined,
  };
}

export const Route = createFileRoute("/login")({
  validateSearch: authSearch,
  head: () => ({ meta: [{ title: "Sign in | Texfolia" }] }),
  component: LoginPage,
});

const socialProviders = [
  { id: "github", label: "GitHub" },
  { id: "gitlab", label: "GitLab" },
  { id: "google", label: "Google" },
  { id: "microsoft", label: "Microsoft" },
] satisfies {
  id: "github" | "gitlab" | "google" | "microsoft";
  label: string;
}[];

type SocialProvider = (typeof socialProviders)[number]["id"];
type EmailOtpFlow = { step: "email" } | { step: "code"; email: string };
type PendingAction = "send" | "verify" | "resend" | SocialProvider;

const loginMethods = new Set<string>([
  ...socialProviders.map((provider) => provider.id),
  "email-otp",
]);

function otpErrorMessage(error: { code?: string; status?: number }) {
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

function socialErrorMessage(error: { status?: number }) {
  if (error.status === 429) {
    return "Too many attempts. Wait for the countdown, then try again.";
  }
  return "This sign-in provider is unavailable. Try again or sign in with email.";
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

function useLogin({
  redirectTo,
  failed,
}: {
  redirectTo: string;
  /** A provider sent the user back without signing in. */
  failed: boolean;
}) {
  const captcha = useCaptcha();
  const requestInFlight = useRef(false);
  const errorToastId = useRef<string | null>(null);
  const showedInitialError = useRef(false);
  const [flow, setFlow] = useState<EmailOtpFlow>({ step: "email" });
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [retryAfter, setRetryAfter] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [lastUsed, setLastUsed] = useState<string | null>(null);
  const retryWait = Math.max(0, Math.ceil((retryAfter - now) / 1000));

  function clearErrorToast() {
    if (!errorToastId.current) return;
    toast.close(errorToastId.current);
    errorToastId.current = null;
  }

  function showError(message: string) {
    clearErrorToast();
    errorToastId.current = toast.add({
      title: message,
      type: "error",
      priority: "high",
    });
  }

  useEffect(() => {
    if (!failed || showedInitialError.current) return;
    showedInitialError.current = true;
    showError(
      "Sign-in could not be completed. Try again or sign in with email.",
    );
  }, [failed]);

  useEffect(() => {
    const method = authClient.getLastUsedLoginMethod();
    setLastUsed(method && loginMethods.has(method) ? method : null);
  }, []);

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
    action: PendingAction,
    request: () => Promise<void>,
  ) {
    if (requestInFlight.current || Date.now() < retryAfter) return;
    requestInFlight.current = true;
    setPending(action);
    clearErrorToast();
    try {
      await request();
    } catch {
      showError(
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
          showError(otpErrorMessage(result.error));
          return;
        }
        setCode("");
        setFlow({ step: "code", email: trimmed });
      } finally {
        captcha.reset();
      }
    });
  }

  const schema = useMemo(
    () =>
      v.object({
        email: v.pipe(
          v.string(),
          v.trim(),
          v.email("Enter a valid email address."),
        ),
      }),
    [],
  );
  const form = useForm({
    schema,
    initialInput: { email: "" },
  });
  const submitEmail = handleSubmit(form, ({ email }) =>
    requestCode("send", email),
  );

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
        showError(otpErrorMessage(result.error ?? {}));
        return;
      }
      // Signing in for an MCP client continues its OAuth request instead;
      // the auth client already follows that redirect.
      if ("redirect" in result.data && result.data.redirect) return;
      window.location.assign(redirectTo);
    });
  }

  async function signInWith(provider: SocialProvider) {
    await runRequest(provider, async () => {
      const { data, error } = await authClient.signIn.social({
        provider,
        callbackURL: redirectTo,
        errorCallbackURL: `/login?redirectTo=${encodeURIComponent(redirectTo)}`,
        fetchOptions: { onResponse, timeout: 15_000 },
      });
      if (error || !data) showError(socialErrorMessage(error ?? {}));
    });
  }

  function changeEmail() {
    setFlow({ step: "email" });
    setCode("");
    clearErrorToast();
  }

  return {
    flow,
    code,
    setCode,
    pending,
    retryWait,
    captcha,
    form,
    lastUsed,
    submitEmail,
    resendCode,
    verifyCode,
    signInWith,
    changeEmail,
  };
}

type Login = ReturnType<typeof useLogin>;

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

function EmailStep({ login }: { login: Login }) {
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

function EmailOtpCodeStep({ login }: { login: Login }) {
  const { code, setCode, pending, retryWait, captcha } = login;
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
        onClick={login.changeEmail}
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
        onClick={() => void login.resendCode()}
      >
        {pending === "resend" ? "Sending code…" : "Resend code"}
      </Button>
    </FieldGroup>
  );
}

function LoginPage() {
  const { redirectTo = "/projects", error } = Route.useSearch();
  const login = useLogin({ redirectTo, failed: !!error });
  const { flow, retryWait } = login;
  const checkingCode = flow.step === "code";

  return (
    <AuthShell
      title={checkingCode ? "Enter your sign-in code" : "Sign in to Texfolia"}
      description={
        checkingCode
          ? `We sent a 6-digit code to ${flow.email}. It expires in 5 minutes.`
          : undefined
      }
    >
      <form
        id="auth-form"
        tabIndex={-1}
        aria-label={checkingCode ? "Enter your sign-in code" : "Sign in"}
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (checkingCode) void login.verifyCode();
          else void login.submitEmail();
        }}
      >
        {retryWait > 0 && (
          <p className="text-muted-foreground text-center text-sm">
            Try again in {retryWait}s.
          </p>
        )}
        {checkingCode ? (
          <EmailOtpCodeStep login={login} />
        ) : (
          <EmailStep login={login} />
        )}
      </form>
    </AuthShell>
  );
}
