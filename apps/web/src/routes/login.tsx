import GitLabIcon from "@iconify-react/thesvg-color/gitlab";
import GoogleIcon from "@iconify-react/thesvg-color/google";
import MicrosoftIcon from "@iconify-react/thesvg-color/microsoft";
import GitHubIcon from "@iconify-react/thesvg/github";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { ArrowLeft } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import * as v from "valibot";

import { authClient } from "#lib/auth-client.ts";
import { LoadingScreen } from "#lib/components/loading-screen.tsx";
import { PlainHeader } from "#lib/components/plain-header.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Card from "#lib/components/ui/card.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import * as OtpInput from "#lib/components/ui/otp-input.tsx";
import { Separator } from "#lib/components/ui/separator.tsx";
import { socialProviders } from "#lib/server/auth.ts";

const providers = [
  { id: "github", label: "GitHub", Icon: GitHubIcon },
  { id: "gitlab", label: "GitLab", Icon: GitLabIcon },
  { id: "google", label: "Google", Icon: GoogleIcon },
  { id: "microsoft", label: "Microsoft", Icon: MicrosoftIcon },
] as const;

const listProviders = createServerFn().handler(() => {
  const configured = socialProviders();
  return providers.flatMap(({ id }) => (configured[id] ? [id] : []));
});

/** Where to go after signing in, as long as it is a page of this site. */
function safeDestination(destination = "/projects") {
  const site = "https://site.invalid";
  const url = destination.startsWith("/") && URL.parse(destination, site);
  return url && url.origin === site
    ? url.pathname + url.search + url.hash
    : "/projects";
}

export const Route = createFileRoute("/login")({
  ssr: "data-only",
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
  loader: () => listProviders(),
  head: () => ({ meta: [{ title: "Sign in | Texfolia" }] }),
  pendingComponent: LoadingScreen,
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
          <Card.Root>
            <Card.Content>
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
  const configured = Route.useLoaderData();
  const { destination } = Route.useRouteContext();
  const [pending, setPending] = useState<ProviderId | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signInWith(provider: ProviderId) {
    setPending(provider);
    setError(null);
    try {
      const { error } = await authClient.signIn.social({
        provider,
        callbackURL: destination,
      });
      // Without an error, the browser is on its way to the provider.
      if (!error) return;
      setError(
        error.status === 429
          ? TOO_MANY
          : "This sign-in provider is unavailable. Try email sign-in.",
      );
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
      <header className="flex flex-col gap-1.5 text-center">
        <h1 className="text-[1.375rem] font-semibold tracking-tight">
          Sign in to Texfolia
        </h1>
        <p className="text-muted-foreground text-xs">
          {configured.length
            ? "Continue with a connected account or email verification code."
            : "Continue with an email verification code."}
        </p>
      </header>

      {configured.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {providers
              .filter(({ id }) => configured.includes(id))
              .map(({ id, label, Icon }) => (
                <Button
                  key={id}
                  variant="outline"
                  size="lg"
                  disabled={pending !== null}
                  loading={pending === id}
                  onClick={() => signInWith(id)}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </Button>
              ))}
          </div>
          <div className="text-muted-foreground flex items-center gap-3 text-xs">
            <Separator className="flex-1" />
            <span>or</span>
            <Separator className="flex-1" />
          </div>
        </>
      )}

      <form onSubmit={submit} className="flex flex-col gap-1">
        <Field.Root>
          <Field.Label>Email</Field.Label>
          <Input
            name="email"
            type="email"
            size="lg"
            placeholder="you@example.com"
            required
            autoComplete="email"
          />
        </Field.Root>
        <Alert.ErrorSlot>{error}</Alert.ErrorSlot>
        <Button
          type="submit"
          size="lg"
          loading={pending === "email"}
          disabled={pending !== null}
          className="w-full"
        >
          Continue with email
        </Button>
      </form>

      <p className="text-muted-foreground text-center text-xs leading-5">
        By continuing, I agree to Texfolia's{" "}
        <Link
          to="/terms"
          className="text-foreground underline underline-offset-4"
        >
          terms of service
        </Link>{" "}
        and{" "}
        <Link
          to="/privacy"
          className="text-foreground underline underline-offset-4"
        >
          privacy policy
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

      <header className="flex flex-col gap-1.5 text-center">
        <h1 className="text-[1.375rem] font-semibold tracking-tight">
          Check your email
        </h1>
        <p className="text-muted-foreground text-xs wrap-anywhere">
          We sent a code to {email}
        </p>
      </header>

      <form
        className="flex flex-col gap-1"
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
        <Alert.ErrorSlot>{error}</Alert.ErrorSlot>
        <div className="flex flex-col gap-2">
          <Button
            type="submit"
            size="lg"
            loading={pending === "verify"}
            className="w-full"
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
