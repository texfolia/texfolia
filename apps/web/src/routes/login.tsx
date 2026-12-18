import { createForm, Form, type FormStore, useField } from "@formisch/solid/v2";
import { ArrowLeft } from "@lucide/solid";
import { createSwitchTransition } from "@solid-primitives/transition-group";
import { useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Field, FieldError, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import {
  OTPInput,
  OTPInputGroup,
  OTPInputSeparator,
  OTPInputSlot,
} from "@ui-sdk/solid/otp-input";
import { Separator } from "@ui-sdk/solid/separator";
import { animate } from "motion";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import * as v from "valibot";

import github from "~/assets/brands/github.svg?raw";
import gitlab from "~/assets/brands/gitlab.svg?raw";
import google from "~/assets/brands/google.svg?raw";
import microsoft from "~/assets/brands/microsoft.svg?raw";
import { Container, Wordmark } from "~/components/site-section";
import { Button, ButtonSpinner } from "~/components/ui/button";
import { authClient } from "~/lib/auth/client";
import { authSearch, loginPath } from "~/lib/auth/sign-in-search";

import styles from "~/components/site.module.css";

const providers = [
  { id: "github", label: "GitHub", icon: github },
  { id: "gitlab", label: "GitLab", icon: gitlab },
  { id: "google", label: "Google", icon: google },
  { id: "microsoft", label: "Microsoft", icon: microsoft },
] as const;

type SocialProvider = (typeof providers)[number]["id"];

const resendDelaySeconds = 30;

const EmailSchema = v.object({
  email: v.pipe(
    v.string(),
    v.trim(),
    v.nonEmpty("Enter your email address."),
    v.email("Enter a valid email address."),
  ),
});

const easeOut = [0.22, 1, 0.36, 1] as const;
const easeIn = [0.4, 0, 1, 1] as const;

function otpError(error: { code?: string; status?: number }) {
  if (error.status === 429)
    return "Too many attempts. Wait a moment and try again.";
  switch (error.code) {
    case "INVALID_OTP":
      return "That code is incorrect. Check your email and try again.";
    case "OTP_EXPIRED":
    case "TOO_MANY_ATTEMPTS":
      return "Request a new sign-in code.";
    case "VERIFICATION_FAILED":
    case "MISSING_RESPONSE":
      return "Complete the security check and try again.";
    default:
      return "Sign-in could not be completed. Try again.";
  }
}

export default function Login() {
  useHead({ tag: "title", props: { children: "Sign in | Texfolia" } });
  const location = useLocation();
  const search = createMemo(() =>
    authSearch(Object.fromEntries(new URLSearchParams(location.search))),
  );
  const redirectTo = () => search().redirectTo ?? "/projects";

  const emailForm = createForm({ schema: EmailSchema });
  const [destination, setDestination] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [verifying, setVerifying] = createSignal(false);
  const [resendIn, setResendIn] = createSignal(0);
  let sending = false;
  let resendTimer: ReturnType<typeof setInterval> | undefined;

  onSettled(() => () => clearInterval(resendTimer));

  function showStep(address: string) {
    setError("");
    setDestination(address);
  }

  function lockResend() {
    const end = Date.now() + resendDelaySeconds * 1000;
    clearInterval(resendTimer);
    setResendIn(resendDelaySeconds);
    resendTimer = setInterval(() => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setResendIn(left);
      if (!left) clearInterval(resendTimer);
    }, 1000);
  }

  async function perform(operation: () => Promise<void>) {
    if (sending) return;
    sending = true;
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch {
      setError("Could not connect. Check your connection and try again.");
    } finally {
      sending = false;
      setBusy(false);
    }
  }

  async function sendCode(email: string) {
    await perform(async () => {
      const result = await authClient.emailOtp.sendVerificationOtp({
        email,
        type: "sign-in",
        fetchOptions: { timeout: 15_000 },
      });
      if (result.error) {
        setError(otpError(result.error));
        return;
      }
      showStep(email);
      lockResend();
    });
  }

  async function verifyCode(otp: string) {
    const email = destination();
    if (!email || verifying()) return;
    setVerifying(true);
    await perform(async () => {
      const { data, error: failure } = await authClient.signIn.emailOtp({
        email,
        otp,
        fetchOptions: { timeout: 15_000 },
      });
      if (failure || !data) {
        setError(otpError(failure ?? {}));
        return;
      }
      if ("redirect" in data && data.redirect) return;
      window.location.assign(redirectTo());
    });
    setVerifying(false);
  }

  function socialSignIn(provider: SocialProvider) {
    return perform(async () => {
      const target = redirectTo();
      const { error: failure } = await authClient.signIn.social({
        provider,
        callbackURL: target,
        errorCallbackURL: loginPath(target),
        fetchOptions: { timeout: 15_000 },
      });
      if (failure) {
        setError(
          failure.status === 429
            ? "Too many attempts. Wait a moment and try again."
            : "This sign-in provider is unavailable. Try email sign-in.",
        );
      }
    });
  }

  const errorMessage = () => (
    <Show
      when={
        error() ||
        (!destination() && search().error && "Sign-in could not be completed.")
      }
    >
      {(message) => (
        <p class="text-destructive text-sm" role="alert">
          {message()}
        </p>
      )}
    </Show>
  );

  const onCodeStep = createMemo(() => !!destination());
  const step = createMemo(
    () =>
      (onCodeStep() ? (
        <div class={styles.authStep}>
          <Button
            variant="ghost"
            size="sm"
            class="-ms-2 self-start"
            disabled={busy()}
            onClick={() => showStep("")}
          >
            <ArrowLeft aria-hidden="true" />
            Change email
          </Button>
          <header class="grid gap-2 text-center">
            <h1 class="text-2xl font-semibold tracking-tight">
              Check your email
            </h1>
            <p class="text-muted-foreground text-sm wrap-anywhere">
              We sent a code to {destination()}
            </p>
          </header>
          <form
            class="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void verifyCode(String(form.get("otp") ?? ""));
            }}
          >
            <Field class="grid justify-items-center gap-2">
              <FieldLabel class="sr-only">Verification code</FieldLabel>
              <OTPInput
                name="otp"
                required
                autofocus
                onValueChange={() => setError("")}
                onValueCommit={(value) => void verifyCode(value)}
              >
                <OTPInputGroup class="flex gap-2">
                  <For each={[0, 1, 2]}>
                    {(index) => (
                      <OTPInputSlot class="ms-0 size-10" index={index} />
                    )}
                  </For>
                </OTPInputGroup>
                <OTPInputSeparator />
                <OTPInputGroup class="flex gap-2">
                  <For each={[3, 4, 5]}>
                    {(index) => (
                      <OTPInputSlot class="ms-0 size-10" index={index} />
                    )}
                  </For>
                </OTPInputGroup>
              </OTPInput>
              <FieldError>Enter all six digits.</FieldError>
            </Field>
            {errorMessage()}
            <div class="grid gap-2">
              <Button
                size="lg"
                class="h-10 w-full"
                type="submit"
                disabled={verifying()}
                aria-busy={verifying() ? "true" : undefined}
                focusableWhenDisabled
              >
                <ButtonSpinner />
                Verify code
              </Button>
              <Button
                variant="secondary"
                size="lg"
                class="h-10 w-full"
                type="button"
                disabled={resendIn() > 0}
                onClick={() => sendCode(destination())}
              >
                <ButtonSpinner />
                {resendIn() > 0 ? `Resend in ${resendIn()}` : "Resend code"}
              </Button>
            </div>
          </form>
        </div>
      ) : (
        <div class={styles.authStep}>
          <h1 class="text-center text-2xl font-semibold tracking-tight">
            Sign in to Texfolia
          </h1>
          <div class="grid grid-cols-2 gap-2.5">
            <For each={providers}>
              {(provider) => (
                <Button
                  variant="outline"
                  class="h-10 gap-2 border-white/15 bg-white/3 px-2 hover:bg-white/10"
                  onClick={() => socialSignIn(provider.id)}
                >
                  <ButtonSpinner />
                  <span
                    data-show="idle"
                    class="inline-flex size-4 shrink-0 [&>svg]:size-full"
                    aria-hidden="true"
                    innerHTML={provider.icon}
                  />
                  {provider.label}
                </Button>
              )}
            </For>
          </div>
          <div class="text-muted-foreground flex items-center gap-3 text-xs">
            <Separator decorative class="flex-1" />
            or
            <Separator decorative class="flex-1" />
          </div>
          <Form
            of={emailForm}
            class="grid gap-4"
            onSubmit={(output) => sendCode(output.email)}
          >
            <EmailField form={emailForm} onInput={() => setError("")} />
            {errorMessage()}
            <Button
              size="lg"
              class="h-10 w-full"
              type="submit"
              disabled={emailForm.isSubmitting}
              aria-busy={emailForm.isSubmitting ? "true" : undefined}
              focusableWhenDisabled
            >
              <ButtonSpinner />
              Continue with email
            </Button>
          </Form>
          <p class="text-muted-foreground text-center text-xs leading-5 text-balance">
            By continuing, I agree to Texfolia's{" "}
            <a
              href="/terms"
              class="text-foreground underline underline-offset-4"
            >
              terms of service
            </a>{" "}
            and{" "}
            <a
              href="/privacy"
              class="text-foreground underline underline-offset-4"
            >
              privacy policy
            </a>
          </p>
        </div>
      )) as HTMLElement,
  );

  const reducedMotion = () =>
    matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rendered = createSwitchTransition(step, {
    mode: "out-in",
    onExit(el, done) {
      const offset = reducedMotion() ? 0 : 8;
      animate(
        el,
        { opacity: 0, y: offset, filter: "blur(4px)" },
        { duration: 0.15, ease: easeIn, onComplete: done },
      );
    },
    onEnter(el, done) {
      el.style.opacity = "0";
      queueMicrotask(() => {
        const offset = reducedMotion() ? 0 : 8;
        animate(
          el,
          {
            opacity: [0, 1],
            y: [offset, 0],
            filter: ["blur(4px)", "blur(0px)"],
          },
          { duration: 0.25, ease: easeOut, onComplete: done },
        );
      });
    },
  });

  return (
    <main class={[styles.site, styles.auth]}>
      <Container class={styles.authTopBar}>
        <Wordmark />
      </Container>
      <div class={styles.authForm}>{rendered()}</div>
    </main>
  );
}

function EmailField(props: {
  form: FormStore<typeof EmailSchema>;
  onInput: () => void;
}) {
  const field = useField(props.form, { path: ["email"] });
  return (
    <Field class="grid gap-2" invalid={!!field.errors}>
      <FieldLabel>Email</FieldLabel>
      <Input
        name={field.props.name}
        ref={field.props.ref}
        onFocus={field.props.onFocus}
        onBlur={field.props.onBlur}
        value={field.input ?? ""}
        onValueChange={(value) => {
          field.onInput(value);
          props.onInput();
        }}
        class="h-10 px-3"
        type="email"
        autocomplete="email"
        placeholder="you@example.com"
      />
      <FieldError>{field.errors?.[0]}</FieldError>
    </Field>
  );
}
