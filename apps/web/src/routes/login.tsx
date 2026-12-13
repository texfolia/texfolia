import { useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Button } from "#/components/ui/button";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "#/components/ui/input";
import { OTPInput, OTPInputGroup, OTPInputSlot } from "@ui-sdk/solid/otp-input";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { GitHubIcon } from "#/components/icons/github";
import { GitLabIcon } from "#/components/icons/gitlab";
import { GoogleIcon } from "#/components/icons/google";
import { MicrosoftIcon } from "#/components/icons/microsoft";
import { authClient } from "#/lib/auth/client";
import { authSearch } from "#/lib/auth/sign-in-search";

const providers = [
  { id: "github", label: "GitHub", Icon: GitHubIcon },
  { id: "gitlab", label: "GitLab", Icon: GitLabIcon },
  { id: "google", label: "Google", Icon: GoogleIcon },
  { id: "microsoft", label: "Microsoft", Icon: MicrosoftIcon },
] as const;

type SocialProvider = (typeof providers)[number]["id"];
type SignInStep = { step: "email" } | { step: "code"; email: string };

const slots = [0, 1, 2, 3, 4, 5];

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

  const [step, setStep] = createSignal<SignInStep>({ step: "email" });
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [lastMethod, setLastMethod] = createSignal<string | null>(null);
  let sending = false;

  onSettled(() => {
    setLastMethod(authClient.getLastUsedLoginMethod() ?? null);
  });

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
    const destination = email.trim();
    if (!destination) return;

    await perform(async () => {
      const result = await authClient.emailOtp.sendVerificationOtp({
        email: destination,
        type: "sign-in",
        fetchOptions: {
          timeout: 15_000,
        },
      });
      if (result.error) {
        setError(otpError(result.error));
        return;
      }
      setStep({ step: "code", email: destination });
    });
  }

  async function verifyCode(otp: string) {
    const current = step();
    if (current.step !== "code" || !/^\d{6}$/.test(otp)) return;
    await perform(async () => {
      const { data, error: failure } = await authClient.signIn.emailOtp({
        email: current.email,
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
  }

  function socialSignIn(provider: SocialProvider) {
    return perform(async () => {
      const target = redirectTo();
      const { error: failure } = await authClient.signIn.social({
        provider,
        callbackURL: target,
        errorCallbackURL: `/login?${new URLSearchParams({ redirectTo: target })}`,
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

  async function resendCode() {
    const current = step();
    if (current.step === "code") await sendCode(current.email);
  }

  const destinationEmail = () => {
    const current = step();
    return current.step === "code" ? current.email : "";
  };

  function changeEmail() {
    setStep({ step: "email" });
    setError("");
  }

  return (
    <main class="flex min-h-dvh flex-col justify-center px-6 py-12">
      <section class="mx-auto w-full max-w-sm">
        <a class="text-sm font-semibold" href="/">
          Texfolia
        </a>
        <h1 class="mt-3 mb-6 text-3xl font-semibold tracking-tight">Sign in</h1>
        <Show when={step().step === "email"}>
          <div class="mb-6 grid grid-cols-2 gap-2">
            <For each={providers}>
              {(provider) => (
                <Button variant="outline"
                  class="secondary gap-2"
                  disabled={busy()}
                  onClick={() => socialSignIn(provider.id)}
                >
                  <provider.Icon class="size-4" />
                  {provider.label}
                  <Show when={lastMethod() === provider.id}>
                    <span class="sr-only"> (last used)</span>
                  </Show>
                </Button>
              )}
            </For>
          </div>
        </Show>
        <form
          class="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            if (step().step === "email")
              void sendCode(String(form.get("email") ?? ""));
            else void verifyCode(String(form.get("otp") ?? ""));
          }}
        >
          <Show
            when={step().step === "email"}
            fallback={
              <Field class="grid gap-2">
                <FieldLabel>Verification code</FieldLabel>
                <p class="text-muted-foreground text-sm">
                  Enter the code sent to {destinationEmail()}.
                </p>
                <OTPInput name="otp" maxLength={6} required>
                  <OTPInputGroup class="flex gap-2">
                    <For each={slots}>
                      {(index) => (
                        <OTPInputSlot class="otp-slot" index={index} />
                      )}
                    </For>
                  </OTPInputGroup>
                </OTPInput>
              </Field>
            }
          >
            <Field class="grid gap-2">
              <FieldLabel>Email</FieldLabel>
              <Input
                class="input"
                name="email"
                type="email"
                autocomplete="email"
                required
              />
            </Field>
          </Show>
          <Show
            when={
              error() || (search().error && "Sign-in could not be completed.")
            }
          >
            {(message) => (
              <p class="text-destructive text-sm" role="alert">
                {message()}
              </p>
            )}
          </Show>
          <Button variant="outline" class="primary" type="submit" disabled={busy()}>
            {step().step === "email" ? "Send sign-in code" : "Verify code"}
          </Button>
          <Show when={step().step === "code"}>
            <div class="flex gap-2">
              <Button variant="outline" class="secondary" disabled={busy()} onClick={resendCode}>
                Resend code
              </Button>
              <Button variant="outline" class="secondary" disabled={busy()} onClick={changeEmail}>
                Change email
              </Button>
            </div>
          </Show>
        </form>
      </section>
    </main>
  );
}
