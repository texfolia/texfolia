import { useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Field, FieldError, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { OTPInput, OTPInputGroup, OTPInputSlot } from "@ui-sdk/solid/otp-input";
import { Separator } from "@ui-sdk/solid/separator";
import { createMemo, createSignal, For, Show } from "solid-js";

import github from "~/assets/brands/github.svg?raw";
import gitlab from "~/assets/brands/gitlab.svg?raw";
import google from "~/assets/brands/google.svg?raw";
import microsoft from "~/assets/brands/microsoft.svg?raw";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { HomeLogo } from "~/components/ui/logo";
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

  const [destination, setDestination] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  let sending = false;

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
    const address = email.trim();
    if (!address) return;

    await perform(async () => {
      const result = await authClient.emailOtp.sendVerificationOtp({
        email: address,
        type: "sign-in",
        fetchOptions: {
          timeout: 15_000,
        },
      });
      if (result.error) {
        setError(otpError(result.error));
        return;
      }
      setDestination(address);
    });
  }

  async function verifyCode(otp: string) {
    const email = destination();
    if (!email || !/^\d{6}$/.test(otp)) return;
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

  return (
    <main class={[styles.site, styles.auth]}>
      <Card class={styles.authPanel}>
        <HomeLogo />
        <header class="grid gap-2 text-center">
          <h1 class="text-2xl font-semibold tracking-tight">
            {destination() ? "Check your email" : "Sign in to Texfolia"}
          </h1>
          <Show when={destination()}>
            <p class="text-muted-foreground text-sm wrap-anywhere">
              Enter the six-digit code sent to {destination()}.
            </p>
          </Show>
        </header>
        <Show when={!destination()}>
          <div class="grid grid-cols-2 gap-2.5">
            <For each={providers}>
              {(provider) => (
                <Button
                  variant="outline"
                  class="h-10 gap-2 border-white/15 bg-white/3 px-2 hover:bg-white/10"
                  disabled={busy()}
                  onClick={() => socialSignIn(provider.id)}
                >
                  <span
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
        </Show>
        <form
          class="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            if (destination()) void verifyCode(String(form.get("otp") ?? ""));
            else void sendCode(String(form.get("email") ?? ""));
          }}
        >
          <Show
            when={destination()}
            fallback={
              <Field class="grid gap-2">
                <FieldLabel>Email</FieldLabel>
                <Input
                  name="email"
                  class="h-10 px-3"
                  type="email"
                  autocomplete="email"
                  placeholder="you@example.com"
                  required
                  onValueChange={() => setError("")}
                />
                <FieldError match="valueMissing">
                  Enter your email address.
                </FieldError>
                <FieldError match="typeMismatch">
                  Enter a valid email address.
                </FieldError>
              </Field>
            }
          >
            <Field class="grid gap-2">
              <FieldLabel>Verification code</FieldLabel>
              <OTPInput
                name="otp"
                maxLength={6}
                required
                onValueChange={() => setError("")}
              >
                <OTPInputGroup class="flex w-full gap-2">
                  <For each={slots}>
                    {(index) => (
                      <OTPInputSlot
                        class="ms-0 h-12 min-w-0 flex-1 text-lg"
                        index={index}
                      />
                    )}
                  </For>
                </OTPInputGroup>
              </OTPInput>
              <FieldError>Enter all six digits.</FieldError>
            </Field>
          </Show>
          <Show
            when={
              error() ||
              (!destination() &&
                search().error &&
                "Sign-in could not be completed.")
            }
          >
            {(message) => (
              <p class="text-destructive text-sm" role="alert">
                {message()}
              </p>
            )}
          </Show>
          <Button size="lg" class="h-10 w-full" type="submit" disabled={busy()}>
            {destination() ? "Verify code" : "Continue with email"}
          </Button>
        </form>
        <Show when={destination()}>
          <div class="flex justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy()}
              onClick={() => sendCode(destination())}
            >
              Resend code
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy()}
              onClick={() => {
                setDestination("");
                setError("");
              }}
            >
              Change email
            </Button>
          </div>
        </Show>
      </Card>
    </main>
  );
}
