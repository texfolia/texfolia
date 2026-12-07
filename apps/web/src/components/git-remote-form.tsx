import { Button } from "@texfolia/ui/components/button";
import { Input } from "@texfolia/ui/components/input";
import { Label } from "@texfolia/ui/components/label";
import { useEffect, useState } from "react";
import * as v from "valibot";

import { authClient } from "#/features/auth/auth-client";
import { getGitAccounts } from "#/lib/git/git.functions";
import {
  type GitProvider,
  gitProvider,
  gitProviderIds,
  gitProviders,
} from "#/lib/git/providers";
import { gitRemoteMessage, gitRemoteSchema } from "#/lib/git/schema";

export async function connectGitAccount(
  provider: GitProvider,
  // Where to go when the provider or Texfolia refuses. It gets `?error=`.
  urls: { callbackURL?: string; errorCallbackURL?: string } = {},
) {
  const result = await authClient.linkSocial({
    provider,
    scopes: [...gitProvider(provider).scopes],
    callbackURL: window.location.href,
    ...urls,
  });
  if (result.error)
    throw new Error(result.error.message ?? "Could not connect account.");
}

export function GitRemoteForm({
  mode,
  onConnect,
  disabled = false,
}: {
  mode: "import" | "link";
  onConnect: (url: string, name: string) => Promise<void>;
  disabled?: boolean;
}) {
  const key = `texfolia.git.${mode}`;
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [accounts, setAccounts] = useState<Record<GitProvider, boolean>>(
    () =>
      Object.fromEntries(gitProviderIds.map((id) => [id, false])) as Record<
        GitProvider,
        boolean
      >,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    // Session storage throws when site data is blocked; the form starts empty.
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(key);
    } catch {
      // Session storage is optional.
    }
    if (saved) {
      const parts = saved.split("\n");
      setUrl(parts[0] ?? "");
      setName(parts[1] ?? "");
    }
    void getGitAccounts()
      .then(setAccounts)
      .catch(() =>
        setError("Could not check git accounts. Try reopening this panel."),
      );
  }, [key]);
  const parsed = v.safeParse(gitRemoteSchema, url);
  const provider = parsed.success ? parsed.output.provider : null;
  async function authorize(provider: GitProvider) {
    setError("");
    setBusy(true);
    try {
      try {
        sessionStorage.setItem(key, `${url}\n${name}`);
      } catch {
        // Session storage is optional.
      }
      await connectGitAccount(provider);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not connect account.",
      );
      setBusy(false);
    }
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setError("");
        if (!parsed.success) {
          setError(gitRemoteMessage);
          return;
        }
        if (!accounts[parsed.output.provider]) {
          await authorize(parsed.output.provider);
          return;
        }
        setBusy(true);
        try {
          await onConnect(url, name);
          try {
            sessionStorage.removeItem(key);
          } catch {
            // Session storage is optional.
          }
        } catch (error) {
          setError(
            error instanceof Error
              ? error.message
              : "Could not connect repository.",
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      {mode === "import" && (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`git-name-${mode}`}>Project name</Label>
          <Input
            id={`git-name-${mode}`}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={disabled || busy}
          />
        </div>
      )}
      <div className="flex flex-col gap-1">
        <Label htmlFor={`git-url-${mode}`}>Repository URL</Label>
        <Input
          id={`git-url-${mode}`}
          type="url"
          required
          placeholder={gitProviders[0].exampleUrl}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={disabled || busy}
        />
      </div>
      <p className="text-muted-foreground text-xs">
        {mode === "link"
          ? "Link an empty repository to push these project files to it. Import an existing repository from Projects."
          : "Import a public or private repository, including its git history."}
      </p>
      <Button
        className="self-start"
        size="sm"
        type="submit"
        disabled={disabled || busy}
      >
        {busy
          ? "Connecting…"
          : provider && !accounts[provider]
            ? `Authorize ${gitProvider(provider).label}`
            : mode === "import"
              ? "Import repository"
              : "Link repository"}
      </Button>
      <div className="flex flex-wrap gap-2">
        {gitProviders.map(({ id: p, label }) => (
          <Button
            key={p}
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled || busy}
            onClick={() => void authorize(p)}
          >
            {accounts[p] ? "Reconnect" : "Connect"} {label}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      )}
    </form>
  );
}
