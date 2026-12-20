<script lang="ts">
  import GitLabIcon from "@iconify-svelte/thesvg-color/gitlab";
  import GoogleIcon from "@iconify-svelte/thesvg-color/google";
  import MicrosoftIcon from "@iconify-svelte/thesvg-color/microsoft";
  import GitHubIcon from "@iconify-svelte/thesvg/github";
  import { ArrowLeft } from "@lucide/svelte";
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import { Input } from "@ui-sdk/svelte/input";
  import {
    OTPInput,
    OTPInputGroup,
    OTPInputSeparator,
    OTPInputSlot,
  } from "@ui-sdk/svelte/otp-input";
  import { Separator } from "@ui-sdk/svelte/separator";

  import { authClient } from "#lib/auth-client.ts";
  import LogoMark from "#lib/components/ui/logo-mark.svelte";

  import type { PageData } from "./$types";

  import styles from "#lib/components/site.module.css";
  import buttonStyles from "#lib/components/ui/button.module.css";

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

<main class="{styles.site} {styles.auth} min-h-dvh">
  <div class="{styles.container} {styles.authTopBar}">
    <a class={styles.wordmark} href="/">
      <LogoMark class="size-5" />
      <span>Texfolia</span>
    </a>
  </div>

  <div class={styles.authForm}>
    {#if destination}
      <div class={styles.authStep}>
        <button
          type="button"
          data-variant="ghost"
          data-size="sm"
          class="{buttonStyles.button} -ms-2 self-start"
          disabled={busy}
          onclick={() => {
            destination = "";
            otp = "";
            error = "";
            resendIn = 0;
          }}
        >
          <ArrowLeft aria-hidden="true" />
          Change email
        </button>

        <header class="grid gap-2 text-center">
          <h1 class="text-2xl font-semibold tracking-tight">
            Check your email
          </h1>
          <p class="text-muted-foreground text-sm wrap-anywhere">
            We sent a code to {destination}
          </p>
        </header>

        <form
          class="grid gap-4"
          onsubmit={(event) => {
            event.preventDefault();
            void verifyCode(otp);
          }}
        >
          <Field class="grid justify-items-center gap-2">
            <FieldLabel class="sr-only">Verification code</FieldLabel>
            <OTPInput maxLength={6} bind:value={otp}>
              <OTPInputGroup class="flex gap-2">
                <OTPInputSlot class="ms-0 size-10" index={0} />
                <OTPInputSlot class="ms-0 size-10" index={1} />
                <OTPInputSlot class="ms-0 size-10" index={2} />
              </OTPInputGroup>
              <OTPInputSeparator />
              <OTPInputGroup class="flex gap-2">
                <OTPInputSlot class="ms-0 size-10" index={3} />
                <OTPInputSlot class="ms-0 size-10" index={4} />
                <OTPInputSlot class="ms-0 size-10" index={5} />
              </OTPInputGroup>
            </OTPInput>
          </Field>

          {#if error}
            <p class="text-destructive text-sm" role="alert">{error}</p>
          {/if}

          <div class="grid gap-2">
            <button
              type="submit"
              data-variant="default"
              data-size="lg"
              class="{buttonStyles.button} h-10 w-full"
              disabled={verifying}
              aria-busy={verifying ? "true" : undefined}
            >
              Verify code
            </button>
            <button
              type="button"
              data-variant="secondary"
              data-size="lg"
              class="{buttonStyles.button} h-10 w-full"
              disabled={resendIn > 0 || busy}
              onclick={() => requestCode(destination)}
            >
              {resendIn > 0 ? `Resend in ${resendIn}` : "Resend code"}
            </button>
          </div>
        </form>
      </div>
    {:else}
      <div class={styles.authStep}>
        <h1 class="text-center text-2xl font-semibold tracking-tight">
          Sign in to Texfolia
        </h1>

        <div class="grid grid-cols-2 gap-2.5">
          {#each providers as provider (provider.id)}
            <button
              type="button"
              data-variant="outline"
              class="{buttonStyles.button} h-10 gap-2 border-white/15 bg-white/3 px-2 hover:bg-white/10"
              disabled={busy}
              onclick={() => socialSignIn(provider.id)}
            >
              <provider.Icon class="size-4 shrink-0" aria-hidden="true" />
              {provider.label}
            </button>
          {/each}
        </div>

        <div class="text-muted-foreground flex items-center gap-3 text-xs">
          <Separator decorative class="flex-1" />
          or
          <Separator decorative class="flex-1" />
        </div>

        <form onsubmit={sendCode} class="grid gap-4">
          <Field class="grid gap-2">
            <FieldLabel>Email</FieldLabel>
            <Input
              type="email"
              bind:value={email}
              placeholder="you@example.com"
              required
              autocomplete="email"
              class="h-10 px-3"
            />
          </Field>

          {#if error}
            <p class="text-destructive text-sm" role="alert">{error}</p>
          {/if}

          <button
            type="submit"
            data-variant="default"
            data-size="lg"
            class="{buttonStyles.button} h-10 w-full"
            disabled={busy}
            aria-busy={busy ? "true" : undefined}
          >
            Continue with email
          </button>
        </form>

        <p
          class="text-muted-foreground text-center text-xs leading-5 text-balance"
        >
          By continuing, I agree to Texfolia's
          <a href="/terms" class="text-foreground underline underline-offset-4">
            terms of service
          </a>
          and
          <a
            href="/privacy"
            class="text-foreground underline underline-offset-4"
          >
            privacy policy
          </a>
        </p>
      </div>
    {/if}
  </div>
</main>
