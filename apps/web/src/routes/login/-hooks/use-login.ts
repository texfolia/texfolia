import { handleSubmit, useForm } from "@formisch/react";
import { useEffect, useState } from "react";
import * as v from "valibot";

import { authClient } from "#/lib/auth-client";
import { useEmailOtp } from "#/routes/login/-components/email-otp-step";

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

const loginMethods = new Set<string>([
  ...socialProviders.map((provider) => provider.id),
  "email-otp",
]);

export const emailSchema = v.pipe(
  v.string(),
  v.trim(),
  v.email("Enter a valid email address."),
);

function socialErrorMessage(error: { status?: number }) {
  if (error.status === 429) {
    return "Too many attempts. Wait for the countdown, then try again.";
  }
  return "This sign-in provider is unavailable. Try again or sign in with email.";
}

/** Social sign-in, then an email code. */
export function useLogin({
  redirectTo,
  failed,
}: {
  redirectTo: string;
  /** A provider sent the user back without signing in. */
  failed: boolean;
}) {
  const otp = useEmailOtp<SocialProvider>({
    redirectTo,
    initialError: failed
      ? "Sign-in could not be completed. Try again or sign in with email."
      : null,
  });
  const [lastUsed, setLastUsed] = useState<string | null>(null);

  useEffect(() => {
    const method = authClient.getLastUsedLoginMethod();
    setLastUsed(method && loginMethods.has(method) ? method : null);
  }, []);

  const form = useForm({
    schema: v.object({ email: emailSchema }),
    initialInput: { email: "" },
  });
  const submitEmail = handleSubmit(form, ({ email }) => otp.sendCode(email));

  async function signInWith(provider: SocialProvider) {
    await otp.runRequest(provider, async () => {
      const { data, error } = await authClient.signIn.social({
        provider,
        callbackURL: redirectTo,
        errorCallbackURL: `/login?redirectTo=${encodeURIComponent(redirectTo)}`,
        fetchOptions: { onResponse: otp.onResponse, timeout: 15_000 },
      });
      if (error || !data) otp.setError(socialErrorMessage(error ?? {}));
    });
  }

  return { ...otp, form, submitEmail, signInWith, lastUsed };
}

export type Login = ReturnType<typeof useLogin>;
