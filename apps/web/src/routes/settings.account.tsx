import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { Button, buttonVariants } from "@texfolia/ui/components/button";
import { Field, FieldLabel } from "@texfolia/ui/components/field";
import { Input } from "@texfolia/ui/components/input";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@texfolia/ui/components/item";
import { useCallback, useEffect, useRef, useState } from "react";

import { ConfirmAlert } from "#/components/confirm-dialog";
import { forgetAppSession } from "#/lib/auth/app-session";
import { authClient } from "#/lib/auth/auth-client";
import { TurnstileField } from "#/lib/auth/turnstile-field";
import { useCaptcha } from "#/lib/auth/use-captcha";

type ActiveSession = {
  id: string;
  token: string;
  createdAt: Date | string;
  expiresAt: Date | string;
  ipAddress?: string | null;
  userAgent?: string | null;
};

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatSessionDate(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "" : dateFormat.format(date);
}

function summarizeUserAgent(userAgent: string | null | undefined) {
  if (!userAgent) return "Unknown device";
  const browser = userAgent.includes("Edg/")
    ? "Edge"
    : userAgent.includes("Chrome/")
      ? "Chrome"
      : userAgent.includes("Firefox/")
        ? "Firefox"
        : userAgent.includes("Safari/")
          ? "Safari"
          : "Browser";
  const os = userAgent.includes("Windows")
    ? "Windows"
    : /Mac OS X|Macintosh/.test(userAgent)
      ? "macOS"
      : userAgent.includes("Android")
        ? "Android"
        : /iPhone|iPad|iOS/.test(userAgent)
          ? "iOS"
          : userAgent.includes("Linux")
            ? "Linux"
            : null;
  return os ? `${browser} on ${os}` : browser;
}

function AccountPage() {
  const { user } = Route.useRouteContext();
  const { deletion } = Route.useSearch();
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [image, setImage] = useState(user.image ?? "");
  const [email, setEmail] = useState(user.email);
  const captcha = useCaptcha();
  const emailChanged = email.trim() !== user.email;
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState("");

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError("");
    try {
      const [current, list] = await Promise.all([
        authClient.getSession(),
        authClient.listSessions(),
      ]);
      if (list.error)
        throw new Error(
          list.error.message ?? "Could not load active sessions.",
        );
      setCurrentSessionId(current.data?.session.id ?? null);
      setSessions(list.data ?? []);
    } catch (cause) {
      setSessionsError(
        cause instanceof Error
          ? cause.message
          : "Could not load active sessions.",
      );
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  async function run(operation: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    setMessage("");
    try {
      await operation();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Your account could not be updated. Try again.",
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const otherSessionCount = sessions.filter(
    (item) => item.id !== currentSessionId,
  ).length;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold">Account</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          Manage your profile, sign-in email, active sessions, and account data.
        </p>
      </div>
      {deletion === "blocked" && (
        <p role="alert" className="text-destructive text-sm">
          Your account could not be deleted because you are the only owner of an
          organization. Transfer ownership or delete the organization in{" "}
          <Link to="/settings/organizations" className="underline">
            Organizations settings
          </Link>{" "}
          first.
        </p>
      )}
      {deletion === "subscribed" && (
        <p role="alert" className="text-destructive text-sm">
          Your account could not be deleted because your subscription would keep
          renewing. Cancel it in{" "}
          <Link to="/settings/billing" className="underline">
            Billing settings
          </Link>{" "}
          first. You need not wait for it to end.
        </p>
      )}
      {deletion === "unchecked" && (
        <p role="alert" className="text-destructive text-sm">
          Your account could not be deleted because your subscription could not
          be checked. Try again later.
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <p role="status" className="text-muted-foreground text-sm">
        {message}
      </p>
      <Item variant="outline">
        <ItemContent className="gap-4">
          <ItemTitle>Profile</ItemTitle>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const result = await authClient.updateUser({
                  name: name.trim(),
                  image: image.trim() || null,
                });
                if (result.error)
                  throw new Error(
                    result.error.message ?? "Could not save profile.",
                  );
                // The header and menus show the name and picture.
                forgetAppSession();
                await router.invalidate();
                setMessage("Profile saved.");
              });
            }}
          >
            <Field>
              <FieldLabel htmlFor="account-name">Name</FieldLabel>
              <Input
                id="account-name"
                required
                maxLength={100}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="account-image">Profile image URL</FieldLabel>
              <Input
                id="account-image"
                type="url"
                value={image}
                placeholder="https://"
                onChange={(event) => setImage(event.target.value)}
              />
            </Field>
            <Button
              className="self-start"
              type="submit"
              disabled={pending || !name.trim()}
            >
              {pending ? "Saving…" : "Save profile"}
            </Button>
          </form>
        </ItemContent>
      </Item>
      <Item variant="outline">
        <ItemContent className="gap-4">
          <ItemTitle>Email</ItemTitle>
          <ItemDescription>
            Your current email is {user.email}. We email a confirmation link
            before a new address becomes your sign-in email.
          </ItemDescription>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const result = await authClient
                  .changeEmail({
                    newEmail: email.trim(),
                    callbackURL: "/settings/account",
                    fetchOptions: { headers: captcha.headers },
                  })
                  .finally(captcha.reset);
                if (result.error)
                  throw new Error(
                    result.error.message ?? "Could not send confirmation link.",
                  );
                setMessage(
                  "Check your email for a link to confirm the change.",
                );
              });
            }}
          >
            <Field>
              <FieldLabel htmlFor="account-email">New email</FieldLabel>
              <Input
                id="account-email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </Field>
            {emailChanged && (
              <TurnstileField {...captcha.field} retryDisabled={pending} />
            )}
            <Button
              className="self-start"
              type="submit"
              variant="outline"
              disabled={pending || !emailChanged || !captcha.token}
            >
              Send confirmation link
            </Button>
          </form>
        </ItemContent>
      </Item>
      <Item variant="outline">
        <ItemContent className="gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <ItemTitle>Active sessions</ItemTitle>
              <ItemDescription>
                Devices currently signed in to your account.
              </ItemDescription>
            </div>
            {otherSessionCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    const result = await authClient.revokeOtherSessions();
                    if (result.error)
                      throw new Error(
                        result.error.message ??
                          "Could not sign out other sessions.",
                      );
                    await loadSessions();
                    setMessage("Signed out of other sessions.");
                  })
                }
              >
                Sign out other sessions
              </Button>
            )}
          </div>
          {sessionsError && (
            <p role="alert" className="text-destructive text-sm">
              {sessionsError}
            </p>
          )}
          {sessionsLoading ? (
            // The current session always exists, so the placeholder is one
            // row with the same box as a loaded row: a 20px name line and a
            // 16px detail line.
            <ul className="divide-y rounded-md border" aria-busy="true">
              <li className="flex flex-col gap-0.5 px-3 py-2.5 text-sm">
                <span className="sr-only">Loading sessions…</span>
                <span
                  aria-hidden="true"
                  className="bg-muted block h-5 w-40 animate-pulse rounded-sm motion-reduce:animate-none"
                />
                <span
                  aria-hidden="true"
                  className="bg-muted block h-4 w-72 max-w-full animate-pulse rounded-sm motion-reduce:animate-none"
                />
              </li>
            </ul>
          ) : sessions.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No active sessions found.
            </p>
          ) : (
            <ul className="divide-y rounded-md border">
              {sessions.map((item) => {
                const isCurrent = item.id === currentSessionId;
                return (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <p className="font-medium">
                        {summarizeUserAgent(item.userAgent)}
                        {isCurrent && (
                          <span className="bg-muted text-muted-foreground ml-2 rounded px-1.5 py-0.5 text-xs font-normal">
                            Current session
                          </span>
                        )}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {item.ipAddress ? `${item.ipAddress} · ` : ""}
                        Signed in {formatSessionDate(item.createdAt)} · Expires{" "}
                        {formatSessionDate(item.expiresAt)}
                      </p>
                    </div>
                    {!isCurrent && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        onClick={() =>
                          void run(async () => {
                            const result = await authClient.revokeSession({
                              token: item.token,
                            });
                            if (result.error)
                              throw new Error(
                                result.error.message ??
                                  "Could not revoke session.",
                              );
                            await loadSessions();
                            setMessage("Session revoked.");
                          })
                        }
                      >
                        Revoke
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </ItemContent>
      </Item>
      <Item variant="outline">
        <ItemContent>
          <ItemTitle>Export account data</ItemTitle>
          <ItemDescription>
            Download a ZIP of your account data, AI chats and usage, and the
            saved files of the personal projects you own. Files of projects
            shared with you are not included.
          </ItemDescription>
          <a
            href="/api/account/export"
            download
            className={buttonVariants({
              variant: "outline",
              className: "mt-4 w-fit",
            })}
          >
            Download my data
          </a>
        </ItemContent>
      </Item>
      <Item variant="outline">
        <ItemContent>
          <ItemTitle>Delete account</ItemTitle>
          <ItemDescription>
            Permanently delete your account and personal projects. This cannot
            be undone. You’ll confirm through an email link.
          </ItemDescription>
          <Button
            variant="destructive"
            className="mt-4 w-fit"
            disabled={pending}
            onClick={() => {
              setError("");
              setConfirmDelete(true);
            }}
          >
            Delete account
          </Button>
        </ItemContent>
      </Item>
      <ConfirmAlert
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete your account?"
        description={`We’ll send a confirmation link to ${user.email}. Following it permanently deletes your account and personal projects.`}
        error={error}
        pending={pending}
        cancelLabel="Keep account"
        action="Send deletion link"
        pendingAction="Sending…"
        onConfirm={() =>
          void run(async () => {
            const result = await authClient.deleteUser({ callbackURL: "/" });
            if (result.error)
              throw new Error(
                result.error.message ?? "Could not request account deletion.",
              );
            setConfirmDelete(false);
            setMessage("Check your email to confirm account deletion.");
          })
        }
      />
    </div>
  );
}

// Why the emailed deletion link was refused, as `organization-policy.ts` names it.
const deletionBlocks = ["blocked", "subscribed", "unchecked"] as const;

export const Route = createFileRoute("/settings/account")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { deletion?: (typeof deletionBlocks)[number] } => ({
    deletion: deletionBlocks.find((reason) => reason === search.deletion),
  }),
  component: AccountPage,
});
