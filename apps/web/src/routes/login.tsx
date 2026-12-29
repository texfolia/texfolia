import GitLabIcon from "@iconify-react/thesvg-color/gitlab";
import GoogleIcon from "@iconify-react/thesvg-color/google";
import MicrosoftIcon from "@iconify-react/thesvg-color/microsoft";
import GitHubIcon from "@iconify-react/thesvg/github";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import * as v from "valibot";

import { authClient } from "#lib/auth-client.ts";
import { PlainHeader } from "#lib/components/plain-header.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Card from "#lib/components/ui/card.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import * as OtpInput from "#lib/components/ui/otp-input.tsx";
import { Separator } from "#lib/components/ui/separator.tsx";

const providers = [
  { id: "github", label: "GitHub", Icon: GitHubIcon },
  { id: "gitlab", label: "GitLab", Icon: GitLabIcon },
  { id: "google", label: "Google", Icon: GoogleIcon },
  { id: "microsoft", label: "Microsoft", Icon: MicrosoftIcon },
] as const;

/** Where to go after signing in, as long as it is a page of this site. */
function safeDestination(destination = "/projects") {
  const site = "https://site.invalid";
  const url = destination.startsWith("/") && URL.parse(destination, site);
  return url && url.origin === site
    ? url.pathname + url.search + url.hash
    : "/projects";
}

export const Route = createFileRoute("/login")({
  validateSearch: v.object({
    redirectTo: v.optional(v.fallback(v.string(), "/projects")),
    // An app that asks for access can require signing in again.
    sig: v.optional(v.fallback(v.string(), "")),
  }),
  beforeLoad: ({ context, search }) => {
    const destination = safeDestination(search.redirectTo);
    if (context.user && !search.sig) throw redirect({ href: destination });
    return { destination };
  },
  head: () => ({ meta: [{ title: "Sign in | Texfolia" }] }),
  component: LoginPage,
});

const OFFLINE = "Could not connect. Check your connection and try again.";
const TOO_MANY = "Too many attempts. Wait a moment and try again.";

function codeError(error: {
  code?: string;
  status?: number;
  message?: string;
}) {
  if (error.status === 429) return TOO_MANY;
  switch (error.code) {
    case "INVALID_OTP":
      return "That code is incorrect. Check your email and try again.";
    case "OTP_EXPIRED":
    case "TOO_MANY_ATTEMPTS":
      return "Request a new sign-in code.";
    default:
      return error.message || "Sign-in could not be completed. Try again.";
  }
}

/** Emails a sign-in code. Returns what went wrong, or null. */
async function sendCode(email: string) {
  try {
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email,
      type: "sign-in",
    });
    return error && codeError(error);
  } catch {
    return OFFLINE;
  }
}

function LoginPage() {
  const [sentTo, setSentTo] = useState("");

  return (
    <main className="bg-background text-foreground flex min-h-dvh flex-col">
      <PlainHeader />
      {/* From a fixed line, so a taller card does not move what is above. */}
      <div className="flex flex-1 items-start justify-center p-6 pt-[max(1.5rem,14dvh)]">
        <div className="w-full max-w-sm">
          <Card.Root className="py-6 sm:py-7">
            <Card.Content className="sm:px-7">
              {sentTo ? (
                <CodeStep email={sentTo} onBack={() => setSentTo("")} />
              ) : (
                <EmailStep onSent={setSentTo} />
              )}
            </Card.Content>
          </Card.Root>
        </div>
      </div>
    </main>
  );
}

function EmailStep({ onSent }: { onSent: (email: string) => void }) {
  // Outside the component, this type would keep the icons in the entry chunk.
  type ProviderId = (typeof providers)[number]["id"];
  const { destination } = Route.useRouteContext();
  const [pending, setPending] = useState<ProviderId | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signInWith(provider: ProviderId, label: string) {
    setPending(provider);
    setError(null);
    try {
      const { error } = await authClient.signIn.social({
        provider,
        callbackURL: destination,
      });
      // Without an error, the browser is on its way to the provider.
      if (!error) return;
      if (error.status === 429) setError(TOO_MANY);
      else if (error.code === "PROVIDER_NOT_FOUND")
        setError(
          `${label} sign-in isn’t configured. Try another sign-in method.`,
        );
      else setError(`${label} sign-in failed. Try again or use email.`);
    } catch {
      setError(OFFLINE);
    }
    setPending(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email")).trim();
    setPending("email");
    const problem = await sendCode(email);
    setPending(null);
    setError(problem);
    if (!problem) onSent(email);
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-2 text-center">
        <h1 className="text-[1.375rem]/7 font-semibold tracking-[-0.035em]">
          Sign in to Texfolia
        </h1>
        <p className="text-muted-foreground text-sm/5 text-balance">
          Use a connected account or an email code.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-2.5">
        {providers.map(({ id, label, Icon }) => (
          <Button
            key={id}
            variant="outline"
            size="lg"
            className="gap-2 px-2 tracking-[-0.01em]"
            disabled={pending !== null}
            loading={pending === id}
            onClick={() => signInWith(id, label)}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </Button>
        ))}
      </div>

      <div className="text-muted-foreground flex items-center gap-3 text-[0.8125rem]/4">
        <Separator className="flex-1" />
        <span>or</span>
        <Separator className="flex-1" />
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field.Root>
          <Field.Label>Email</Field.Label>
          <Input
            name="email"
            type="email"
            size="lg"
            className="text-base sm:text-sm"
            placeholder="you@example.com"
            required
            autoComplete="email"
          />
        </Field.Root>
        <Alert.Message variant="error">{error}</Alert.Message>
        <Button
          type="submit"
          size="lg"
          loading={pending === "email"}
          disabled={pending !== null}
          className="w-full font-semibold tracking-[-0.01em]"
        >
          Continue with email
        </Button>
      </form>

      <p className="text-muted-foreground text-center text-[0.8125rem]/5 text-balance">
        By continuing, you agree to our{" "}
        <Link
          to="/terms"
          className="text-foreground decoration-muted-foreground/50 underline underline-offset-3 hover:decoration-current"
        >
          Terms of Service
        </Link>{" "}
        and{" "}
        <Link
          to="/privacy"
          className="text-foreground decoration-muted-foreground/50 underline underline-offset-3 hover:decoration-current"
        >
          Privacy Policy
        </Link>
        .
      </p>
    </div>
  );
}

const RESEND_SECONDS = 30;

function CodeStep({ email, onBack }: { email: string; onBack: () => void }) {
  const { destination } = Route.useRouteContext();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<"verify" | "resend" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (resendIn === 0) return;
    const timer = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  async function verify(otp: string) {
    if (otp.length < 6 || pending) return;
    setPending("verify");
    setError(null);
    try {
      const { data, error } = await authClient.signIn.emailOtp({ email, otp });
      if (!error) {
        // An app's request for access continues at the address in the answer.
        if (!("url" in data)) window.location.assign(destination);
        return;
      }
      setError(codeError(error));
    } catch {
      setError(OFFLINE);
    }
    setPending(null);
  }

  async function resend() {
    setPending("resend");
    const problem = await sendCode(email);
    setPending(null);
    setError(problem);
    if (problem) return;
    setCode("");
    setResendIn(RESEND_SECONDS);
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button
          variant="ghost"
          size="xs"
          disabled={pending !== null}
          onClick={onBack}
        >
          <ArrowLeft aria-hidden="true" />
          <span>Change email</span>
        </Button>
      </div>

      <header className="flex flex-col gap-2 text-center">
        <h1 className="text-[1.375rem]/7 font-semibold tracking-[-0.035em]">
          Check your email
        </h1>
        <p className="text-muted-foreground text-sm/5 text-balance wrap-anywhere">
          We sent a 6-digit code to
          <span className="text-foreground block font-medium">{email}</span>
        </p>
      </header>

      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void verify(code);
        }}
      >
        <Field.Root>
          <Field.Label className="sr-only">Verification code</Field.Label>
          <div className="flex justify-center">
            <OtpInput.Root
              maxLength={6}
              value={code}
              onValueChange={setCode}
              onValueCommit={verify}
            >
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
        <Alert.Message variant="error">{error}</Alert.Message>
        <div className="flex flex-col gap-2">
          <Button
            type="submit"
            size="lg"
            loading={pending === "verify"}
            className="w-full font-semibold tracking-[-0.01em]"
          >
            Verify code
          </Button>
          <Button
            variant="secondary"
            size="lg"
            disabled={resendIn > 0 || pending !== null}
            className="w-full tabular-nums"
            onClick={resend}
          >
            {/* A space as wide as a digit stands in for the tens. */}
            {resendIn > 0
              ? `Resend in ${String(resendIn).padStart(2, "\u2007")}s`
              : "Resend code"}
          </Button>
        </div>
      </form>
    </div>
  );
}
