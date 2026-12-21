<script lang="ts">
  import GitLabIcon from "@iconify-svelte/thesvg-color/gitlab";
  import GoogleIcon from "@iconify-svelte/thesvg-color/google";
  import MicrosoftIcon from "@iconify-svelte/thesvg-color/microsoft";
  import GitHubIcon from "@iconify-svelte/thesvg/github";
  import { ArrowLeft } from "@lucide/svelte";

  import { authClient } from "#lib/auth-client.ts";
  import LogoMark from "#lib/components/icons/logo-mark.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as OtpInput from "#lib/components/ui/otp-input/index.ts";
  import { Separator } from "#lib/components/ui/separator/index.ts";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  const allProviders = [
    { id: "github", label: "GitHub", Icon: GitHubIcon },
    { id: "gitlab", label: "GitLab", Icon: GitLabIcon },
    { id: "google", label: "Google", Icon: GoogleIcon },
    { id: "microsoft", label: "Microsoft", Icon: MicrosoftIcon },
  ] as const;

  const providers = $derived(
    data.providers?.length
      ? allProviders.filter((p) => data.providers.some((dp) => dp.id === p.id))
      : allProviders,
  );

  let email = $state("");
  let destination = $state("");
  let otp = $state("");
  let submittedOtp = $state("");
  let busy = $state(false);
  let verifying = $state(false);
  let error = $state("");
  let resendIn = $state(0);

  $effect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => {
      resendIn = Math.max(0, resendIn - 1);
    }, 1000);
    return () => clearTimeout(id);
  });

  function otpError(err: { code?: string; status?: number; message?: string }) {
    if (err.status === 429)
      return "Too many attempts. Wait a moment and try again.";
    switch (err.code) {
      case "INVALID_OTP":
        return "That code is incorrect. Check your email and try again.";
      case "OTP_EXPIRED":
      case "TOO_MANY_ATTEMPTS":
        return "Request a new sign-in code.";
      default:
        return err.message || "Sign-in could not be completed. Try again.";
    }
  }

  async function requestCode(address: string) {
    const trimmed = address.trim();
    if (!trimmed || busy) return;
    busy = true;
    error = "";
    try {
      const res = await authClient.emailOtp.sendVerificationOtp({
        email: trimmed,
        type: "sign-in",
      });
      if (res.error) {
        error = otpError(res.error);
        return;
      }
      destination = trimmed;
      otp = "";
      submittedOtp = "";
      resendIn = 30;
    } catch {
      error = "Could not connect. Check your connection and try again.";
    } finally {
      busy = false;
    }
  }

  async function sendCode(event: SubmitEvent) {
    event.preventDefault();
    await requestCode(email);
  }

  async function verifyCode(code: string) {
    if (!destination || code.length < 6 || verifying) return;
    submittedOtp = code;
    verifying = true;
    busy = true;
    error = "";
    try {
      const res = await authClient.signIn.emailOtp({
        email: destination,
        otp: code,
      });
      if (res.error) {
        error = otpError(res.error);
        return;
      }
      window.location.assign(data.redirectTo);
    } catch {
      error = "Could not connect. Check your connection and try again.";
    } finally {
      verifying = false;
      busy = false;
    }
  }

  async function socialSignIn(
    provider: "github" | "gitlab" | "google" | "microsoft",
  ) {
    if (busy) return;
    busy = true;
    error = "";
    try {
      const res = await authClient.signIn.social({
        provider,
        callbackURL: data.redirectTo,
      });
      if (res?.error) {
        error =
          res.error.status === 429
            ? "Too many attempts. Wait a moment and try again."
            : "This sign-in provider is unavailable. Try email sign-in.";
        busy = false;
      }
    } catch {
      error = "Could not connect. Check your connection and try again.";
      busy = false;
    }
  }

  $effect(() => {
    if (otp.length === 6 && otp !== submittedOtp) {
      void verifyCode(otp);
    }
  });
</script>

<svelte:head>
  <title>Sign in | Texfolia</title>
</svelte:head>

<main class="bg-background text-foreground flex min-h-dvh flex-col">
  <div class="mx-auto flex h-15 w-full max-w-6xl items-center px-5">
    <a
      class="inline-flex items-center gap-2 text-[0.9375rem] font-semibold tracking-tight"
      href="/"
    >
      <LogoMark class="size-5" />
      <span>Texfolia</span>
    </a>
  </div>

  <div class="flex flex-1 items-center justify-center p-6">
    <div class="w-full max-w-sm">
      <Card.Root>
        <Card.Content>
          {#if destination}
            <div class="flex flex-col gap-5">
              <div>
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={busy}
                  onclick={() => {
                    destination = "";
                    otp = "";
                    error = "";
                    resendIn = 0;
                  }}
                >
                  <ArrowLeft aria-hidden="true" />
                  <span>Change email</span>
                </Button>
              </div>

              <header class="flex flex-col gap-1.5 text-center">
                <h1 class="text-[1.375rem] font-semibold tracking-tight">
                  Check your email
                </h1>
                <p class="text-muted-foreground text-xs wrap-anywhere">
                  We sent a code to {destination}
                </p>
              </header>

              <form
                class="flex flex-col gap-3.5"
                onsubmit={(event) => {
                  event.preventDefault();
                  void verifyCode(otp);
                }}
              >
                <Field.Root>
                  <Field.Label class="sr-only">Verification code</Field.Label>
                  <div class="flex justify-center">
                    <OtpInput.Root maxLength={6} bind:value={otp}>
                      <OtpInput.Group>
                        <OtpInput.Slot index={0} />
                        <OtpInput.Slot index={1} />
                        <OtpInput.Slot index={2} />
                      </OtpInput.Group>
                      <OtpInput.Separator />
                      <OtpInput.Group>
                        <OtpInput.Slot index={3} />
                        <OtpInput.Slot index={4} />
                        <OtpInput.Slot index={5} />
                      </OtpInput.Group>
                    </OtpInput.Root>
                  </div>
                </Field.Root>

                {#if error}
                  <Alert.Root variant="error">
                    <Alert.Description>{error}</Alert.Description>
                  </Alert.Root>
                {/if}

                <div class="flex flex-col gap-2">
                  <Button
                    type="submit"
                    size="lg"
                    loading={verifying}
                    class="w-full"
                  >
                    Verify code
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    disabled={resendIn > 0 || busy}
                    class="w-full"
                    onclick={() => requestCode(destination)}
                  >
                    {resendIn > 0 ? `Resend in ${resendIn}s` : "Resend code"}
                  </Button>
                </div>
              </form>
            </div>
          {:else}
            <div class="flex flex-col gap-5">
              <header class="flex flex-col gap-1.5 text-center">
                <h1 class="text-[1.375rem] font-semibold tracking-tight">
                  Sign in to Texfolia
                </h1>
                <p class="text-muted-foreground text-xs">
                  Continue with a connected account or email verification code.
                </p>
              </header>

              <div class="grid grid-cols-2 gap-2">
                {#each providers as provider (provider.id)}
                  <Button
                    variant="outline"
                    size="lg"
                    disabled={busy}
                    onclick={() => socialSignIn(provider.id)}
                  >
                    <provider.Icon class="size-4 shrink-0" aria-hidden="true" />
                    <span>{provider.label}</span>
                  </Button>
                {/each}
              </div>

              <div
                class="text-muted-foreground flex items-center gap-3 text-xs"
              >
                <Separator class="flex-1" />
                <span>or</span>
                <Separator class="flex-1" />
              </div>

              <form onsubmit={sendCode} class="flex flex-col gap-3.5">
                <Field.Root>
                  <Field.Label>Email</Field.Label>
                  <Input
                    type="email"
                    size="lg"
                    bind:value={email}
                    placeholder="you@example.com"
                    required
                    autocomplete="email"
                  />
                </Field.Root>

                {#if error}
                  <Alert.Root variant="error">
                    <Alert.Description>{error}</Alert.Description>
                  </Alert.Root>
                {/if}

                <Button type="submit" size="lg" loading={busy} class="w-full">
                  Continue with email
                </Button>
              </form>

              <p class="text-muted-foreground text-center text-xs leading-5">
                By continuing, I agree to Texfolia's
                <a
                  href="/terms"
                  class="text-foreground underline underline-offset-4"
                >
                  terms of service
                </a>
                and
                <a
                  href="/privacy"
                  class="text-foreground underline underline-offset-4"
                >
                  privacy policy
                </a>.
              </p>
            </div>
          {/if}
        </Card.Content>
      </Card.Root>
    </div>
  </div>
</main>
