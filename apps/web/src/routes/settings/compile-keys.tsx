import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@texfolia/ui/components/button";
import { Input } from "@texfolia/ui/components/input";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@texfolia/ui/components/item";
import { useState } from "react";

import { ConfirmAlert } from "#/components/confirm-dialog";
import {
  createCompileKey,
  listCompileKeys,
  revokeCompileKey,
} from "#/lib/compile/keys.functions";

function CompileKeysPage() {
  const keys = Route.useLoaderData();
  const router = useRouter();
  const createKey = useServerFn(createCompileKey);
  const revokeKey = useServerFn(revokeCompileKey);
  const [label, setLabel] = useState("");
  const [newKey, setNewKey] = useState("");
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState<(typeof keys)[number] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    setPending(true);
    setError("");
    try {
      setNewKey(await createKey({ data: label }));
      setCopied(false);
      setLabel("");
      await router.invalidate();
    } catch {
      setError("Could not create a compile key. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function revoke(keyId: string) {
    setPending(true);
    setError("");
    try {
      await revokeKey({ data: keyId });
      setRevoking(null);
      setNewKey("");
      await router.invalidate();
    } catch {
      setError("Could not revoke the key. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold">Compile keys</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          Use compile keys to build LaTeX from an editor or CI. Builds use your
          account's compile allowance.{" "}
          <a
            className="underline underline-offset-4"
            href="https://docs.texfolia.com/cloud-compilation/"
          >
            Set up cloud compilation
          </a>
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <div className="flex min-w-40 flex-1 flex-col gap-2">
          <label className="text-sm font-medium" htmlFor="compile-key-label">
            Key name
          </label>
          <Input
            id="compile-key-label"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Thesis CI"
            autoComplete="off"
            maxLength={80}
            required
          />
        </div>
        <Button type="submit" disabled={pending || !label.trim()}>
          Create key
        </Button>
      </form>
      {error && !revoking && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      {newKey && (
        <div className="flex flex-col gap-2 rounded-md border p-4">
          <label className="text-sm font-medium" htmlFor="new-compile-key">
            Copy this key now. Texfolia shows it only once.
          </label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="new-compile-key"
              className="min-w-40 flex-1 font-mono"
              value={newKey}
              readOnly
            />
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(newKey);
                  setCopied(true);
                } catch {
                  setError("Copy the key from the text field.");
                }
              }}
            >
              {copied ? "Copied" : "Copy key"}
            </Button>
            <Button variant="ghost" onClick={() => setNewKey("")}>
              Dismiss
            </Button>
          </div>
        </div>
      )}
      {keys.length === 0 && (
        <p className="text-muted-foreground text-sm">No compile keys.</p>
      )}
      {keys.map((key) => (
        <Item key={key.id} variant="outline">
          <ItemContent className="min-w-0">
            <ItemTitle className="wrap-anywhere">{key.label}</ItemTitle>
            <ItemDescription>
              Ends in <code>{key.suffix}</code>
            </ItemDescription>
          </ItemContent>
          <Button
            variant="outline"
            disabled={pending}
            aria-label={`Revoke ${key.label}`}
            onClick={() => {
              setError("");
              setRevoking(key);
            }}
          >
            Revoke
          </Button>
        </Item>
      ))}
      <ConfirmAlert
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevoking(null);
            setError("");
          }
        }}
        title={`Revoke ${revoking?.label ?? "compile key"}?`}
        description="Editors and CI jobs that use this key will need a new one."
        action="Revoke key"
        pendingAction="Revoking…"
        pending={pending}
        error={error}
        onConfirm={() => {
          if (revoking) void revoke(revoking.id);
        }}
      />
    </div>
  );
}

export const Route = createFileRoute("/settings/compile-keys")({
  loader: () => listCompileKeys(),
  component: CompileKeysPage,
});
