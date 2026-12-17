import { useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Field, FieldError, FieldLabel } from "@ui-sdk/solid/field";
import { OTPInput, OTPInputGroup, OTPInputSlot } from "@ui-sdk/solid/otp-input";
import { Separator } from "@ui-sdk/solid/separator";
import { createMemo, createSignal, For, Show } from "solid-js";

import { Wordmark } from "~/components/site/site-layout";
import { Button } from "~/components/ui/button";
import { GitHubIcon } from "~/components/ui/icons/github";
import { GitLabIcon } from "~/components/ui/icons/gitlab";
import { GoogleIcon } from "~/components/ui/icons/google";
import { MicrosoftIcon } from "~/components/ui/icons/microsoft";
import { Input } from "~/components/ui/input";
import { authClient } from "~/lib/auth/client";
import { authSearch, loginPath } from "~/lib/auth/sign-in-search";

import marketing from "~/styles/marketing.module.css";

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
    <main
      class={[
        marketing.site,
        "relative flex min-h-dvh flex-col justify-center overflow-x-clip px-5 py-12",
      ]}
    >
      <div class={marketing.heroAtmosphere} aria-hidden="true" />
      <div class={marketing.heroGridBackdrop} aria-hidden="true" />
      <section class={[marketing.authCard, "z-10"]}>
        <div class={marketing.archRim} aria-hidden="true" />
        <Wordmark />
        <h1 class="text-foreground mt-7 text-2xl leading-tight font-medium tracking-[-0.035em]">
          {step().step === "email"
            ? "Enter your workspace"
            : "Check your email"}
        </h1>
        <p class="text-muted-foreground mt-2 text-sm">
          {step().step === "email"
            ? "Continue with a connected account or a six-digit email code."
            : `Enter the verification code sent to ${destinationEmail()}.`}
        </p>

        <Show
          when={step().step === "email"}
          fallback={
            <form
              class="mt-5 grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void verifyCode(String(form.get("otp") ?? ""));
              }}
            >
              <Field class="grid gap-2">
                <FieldLabel>Verification code</FieldLabel>
                <OTPInput
                  name="otp"
                  maxLength={6}
                  required
                  onValueChange={() => setError("")}
                >
                  <OTPInputGroup class="flex w-full justify-between gap-1.5">
                    <For each={slots}>
                      {(index) => (
                        <OTPInputSlot
                          class="h-12 flex-1 rounded-xl text-lg"
                          index={index}
                        />
                      )}
                    </For>
                  </OTPInputGroup>
                </OTPInput>
                <FieldError>Enter all six digits.</FieldError>
              </Field>
              <Show
                when={
                  error() ||
                  (search().error && "Sign-in could not be completed.")
                }
              >
                {(message) => (
                  <p class="text-destructive text-sm" role="alert">
                    {message()}
                  </p>
                )}
              </Show>
              <Button
                size="lg"
                class="h-11 w-full"
                type="submit"
                disabled={busy()}
              >
                Verify code
              </Button>
              <div class="flex justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy()}
                  onClick={resendCode}
                >
                  Resend code
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy()}
                  onClick={changeEmail}
                >
                  Change email
                </Button>
              </div>
            </form>
          }
        >
          <div class="mt-6 grid grid-cols-2 gap-2.5">
            <For each={providers}>
              {(provider) => (
                <Button
                  variant="secondary"
                  size="lg"
                  class="h-10 w-full gap-2"
                  disabled={busy()}
                  onClick={() => socialSignIn(provider.id)}
                >
                  <provider.Icon class="size-4" />
                  <span>{provider.label}</span>
                </Button>
              )}
            </For>
          </div>
          <div class="text-muted-foreground my-6 flex items-center gap-3 text-xs">
            <Separator decorative class="flex-1" />
            <span>or</span>
            <Separator decorative class="flex-1" />
          </div>
          <form
            class="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void sendCode(String(form.get("email") ?? ""));
            }}
          >
            <Field class="grid gap-2">
              <FieldLabel>Email</FieldLabel>
              <Input
                class="border-control h-11 bg-transparent px-4"
                name="email"
                type="email"
                autocomplete="email"
                placeholder="you@university.edu"
                required
              />
              <FieldError match="valueMissing">
                Enter your email address.
              </FieldError>
              <FieldError match="typeMismatch">
                Enter a valid email address.
              </FieldError>
            </Field>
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
            <Button
              size="lg"
              class="h-11 w-full"
              type="submit"
              disabled={busy()}
            >
              Send sign-in code
            </Button>
          </form>
        </Show>
      </section>
    </main>
  );
}
