import { revalidate, useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/solid/alert-dialog";
import { createMemo, createSignal, For, Show } from "solid-js";

import { SettingsFrame } from "~/components/settings/settings-frame";
import { Button } from "~/components/ui/button";
import {
  loadConnections,
  removeConnectedApp,
} from "~/data/settings/connections";
import { authClient } from "~/lib/auth/client";
import {
  gitProvider,
  hasRepositoryAccess,
  isGitProvider,
} from "~/lib/git/providers";

import styles from "~/components/settings/settings.module.css";

const path = "/settings/connections";
const providers = [
  { id: "github", name: "GitHub" },
  { id: "gitlab", name: "GitLab" },
  { id: "google", name: "Google" },
  { id: "microsoft", name: "Microsoft" },
] as const;
type Provider = (typeof providers)[number];
type Disconnect =
  | { type: "provider"; provider: Provider }
  | { type: "app"; clientId: string; name: string };
const callbackMessages: Record<string, string> = {
  access_denied: "The connection was canceled.",
  email_does_not_match:
    "Connect an account with the same email address as your Texfolia account.",
  account_already_linked_to_different_user:
    "That account is connected to another Texfolia account.",
};

export default function Connections() {
  const location = useLocation();
  const data = createMemo(() => loadConnections());
  const callback = createMemo(() =>
    new URLSearchParams(location.search).get("error"),
  );
  const [showCallback, setShowCallback] = createSignal(true);
  const [pending, setPending] = createSignal(false);
  const [disconnect, setDisconnect] = createSignal<Disconnect>();
  const [error, setError] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [freshSession, setFreshSession] = createSignal(false);
  const disconnectName = () => {
    const target = disconnect();
    return target?.type === "provider" ? target.provider.name : target?.name;
  };
  useHead({ tag: "title", props: { children: "Connections | Texfolia" } });

  async function run(operation: () => Promise<void>) {
    if (pending()) return;
    setPending(true);
    setShowCallback(false);
    setFreshSession(false);
    setError("");
    setStatus("");
    try {
      await operation();
      revalidate(loadConnections.keyFor());
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update the connection.",
      );
    } finally {
      setPending(false);
    }
  }

  function connect(provider: Provider) {
    return run(async () => {
      const id = provider.id;
      const { error } = await authClient.linkSocial({
        provider: id,
        callbackURL: path,
        errorCallbackURL: path,
        ...(isGitProvider(id) ? { scopes: [...gitProvider(id).scopes] } : {}),
      });
      if (error)
        throw new Error(error.message ?? "Could not connect the account.");
    });
  }

  function remove(target: Disconnect) {
    return run(async () => {
      if (target.type === "app") {
        await removeConnectedApp(target.clientId);
        setStatus(`${target.name} disconnected.`);
      } else {
        try {
          for (const account of data().accounts) {
            if (account.provider !== target.provider.id) continue;
            const { error } = await authClient.unlinkAccount({
              accountId: account.id,
            });
            if (!error || error.code === "ACCOUNT_NOT_FOUND") continue;
            if (error.code === "SESSION_NOT_FRESH") {
              setFreshSession(true);
              throw new Error(
                "Disconnecting needs a sign-in from the last 24 hours.",
              );
            }
            throw new Error(
              error.message ?? "Could not disconnect the account.",
            );
          }
          setStatus(`${target.provider.name} disconnected.`);
        } finally {
          revalidate(loadConnections.keyFor());
        }
      }
      setDisconnect(undefined);
    });
  }

  return (
    <SettingsFrame title="Connections">
      <section class={styles.group}>
        <h2>Sign-in and Git providers</h2>
        <Show when={showCallback() && callback()}>
          {(code) => (
            <p role="alert" class="mt-2">
              {callbackMessages[code()] ??
                "Could not connect the account. Try again."}
            </p>
          )}
        </Show>
        <Show when={error() && !disconnect()}>
          <p role="alert">{error()}</p>
        </Show>
        <p role="status">{status()}</p>
        <ul class={styles.items}>
          <For each={providers}>
            {(provider) => {
              const accounts = createMemo(() =>
                data().accounts.filter(
                  ({ provider: id }) => id === provider.id,
                ),
              );
              const repositoryAccess = () =>
                accounts().some(
                  ({ scope }) =>
                    isGitProvider(provider.id) &&
                    hasRepositoryAccess(provider.id, scope),
                );
              const label = () => {
                if (!accounts().length) return "Connect";
                return isGitProvider(provider.id) && !repositoryAccess()
                  ? "Grant repository access"
                  : "Reconnect";
              };
              return (
                <li>
                  <div>
                    <p class="font-medium">{provider.name}</p>
                    <p class="text-muted-foreground text-sm">
                      {accounts().length
                        ? isGitProvider(provider.id)
                          ? repositoryAccess()
                            ? "Repository access granted"
                            : "Sign-in only"
                          : "Connected"
                        : "Not connected"}
                    </p>
                  </div>
                  <div class="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      disabled={pending()}
                      aria-label={`${label()} ${provider.name}`}
                      onClick={() => connect(provider)}
                    >
                      {label()}
                    </Button>
                    <Show when={accounts().length > 0}>
                      <Button
                        variant="outline"
                        disabled={pending()}
                        aria-label={`Disconnect ${provider.name}`}
                        onClick={() => {
                          setError("");
                          setDisconnect({ type: "provider", provider });
                        }}
                      >
                        Disconnect
                      </Button>
                    </Show>
                  </div>
                </li>
              );
            }}
          </For>
        </ul>
      </section>
      <section class={styles.group}>
        <h2>MCP apps</h2>
        <p class="text-muted-foreground text-sm">
          Connected apps can access your projects.{" "}
          <a class="underline" href="https://docs.texfolia.com/mcp/">
            Connect an app
          </a>
        </p>
        <ul class={styles.items}>
          <For each={data().apps} fallback={<li>No apps connected.</li>}>
            {(app) => (
              <li>
                <div>
                  <p>{app.name ?? "Unnamed app"}</p>
                  <p class="text-muted-foreground text-sm">
                    {app.canWrite
                      ? "Can view and change projects"
                      : "Can view projects"}
                  </p>
                  <Show when={app.publisher}>
                    <p class="text-muted-foreground text-sm">
                      From {app.publisher}
                    </p>
                  </Show>
                </div>
                <Button
                  variant="outline"
                  disabled={pending()}
                  aria-label={`Disconnect ${app.name ?? "Unnamed app"}`}
                  onClick={() => {
                    setError("");
                    setDisconnect({
                      type: "app",
                      clientId: app.clientId,
                      name: app.name ?? "Unnamed app",
                    });
                  }}
                >
                  Disconnect
                </Button>
              </li>
            )}
          </For>
        </ul>
      </section>
      <AlertDialog
        open={Boolean(disconnect())}
        onOpenChange={(open) => {
          if (!open && !pending()) setDisconnect(undefined);
        }}
      >
        <AlertDialogBackdrop />
        <Show when={disconnect()} keyed>
          {(target) => (
            <AlertDialogContent class="border-control bg-background text-foreground rounded-lg border p-5 shadow-xl">
              <AlertDialogTitle class="text-lg font-semibold">
                Disconnect {disconnectName()}?
              </AlertDialogTitle>
              <AlertDialogDescription class="mt-2">
                {target.type === "app"
                  ? "This app loses access to your projects immediately."
                  : "Texfolia removes its access tokens. You can still sign in with an email code."}
              </AlertDialogDescription>
              <Show when={error()}>
                <p role="alert" class="mt-2">
                  {error()}{" "}
                  <Show when={freshSession()}>
                    <a
                      class="underline"
                      href={`/login?${new URLSearchParams({ redirectTo: path })}`}
                    >
                      Sign in again
                    </a>
                  </Show>
                </p>
              </Show>
              <div class="mt-4 flex gap-2">
                <AlertDialogClose disabled={pending()}>
                  Keep connected
                </AlertDialogClose>
                <Button
                  data-agent-confirm="Removes this connection's access to your account"
                  disabled={pending()}
                  onClick={() => remove(target)}
                >
                  Disconnect
                </Button>
              </div>
            </AlertDialogContent>
          )}
        </Show>
      </AlertDialog>
    </SettingsFrame>
  );
}
