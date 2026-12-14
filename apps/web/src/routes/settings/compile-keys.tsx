import { revalidate } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/solid/alert-dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { createMemo, createSignal, For, Show } from "solid-js";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import {
  addCompileKey,
  loadCompileKeys,
  removeCompileKey,
} from "#/features/settings/compile-keys";
import { SettingsFrame } from "#/features/settings/settings-frame";

export default function CompileKeys() {
  const keys = createMemo(() => loadCompileKeys());
  const [created, setCreated] = createSignal("");
  const [revoke, setRevoke] = createSignal<{ id: string; label: string }>();
  const [status, setStatus] = createSignal("");
  const [error, setError] = createSignal("");
  const [pending, setPending] = createSignal(false);
  useHead({ tag: "title", props: { children: "Compile keys | Texfolia" } });

  async function change(operation: () => Promise<void>) {
    if (pending()) return;
    setPending(true);
    setError("");
    setStatus("");
    try {
      await operation();
      revalidate(loadCompileKeys.keyFor());
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update compile keys.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsFrame>
      <h1 class="mb-2 text-2xl font-semibold">Compile keys</h1>
      <p class="mb-4 text-sm">
        Compile keys let editors and CI use your account’s Cloud Compiler
        allowance.{" "}
        <a
          class="underline"
          href="https://docs.texfolia.com/cloud-compilation/"
        >
          Cloud compilation setup
        </a>
      </p>
      <form
        class="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const name = String(new FormData(form).get("label") ?? "");
          void change(async () => {
            setCreated(await addCompileKey(name));
            form.reset();
          });
        }}
      >
        <Field class="grid gap-1">
          <FieldLabel>Key name</FieldLabel>
          <Input
            class="input"
            name="label"
            maxlength={80}
            autocomplete="off"
            required
          />
        </Field>
        <Button
          variant="outline"
          class="primary"
          type="submit"
          disabled={pending()}
        >
          Create key
        </Button>
      </form>
      <Show when={created()}>
        <section class="border-border mt-4 grid gap-2 rounded border p-3">
          <Field class="grid gap-1">
            <FieldLabel>
              Copy this key now. Texfolia shows it only once.
            </FieldLabel>
            <Input class="input font-mono" value={created()} readonly />
          </Field>
          <div class="flex gap-2">
            <Button
              variant="outline"
              class="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(created());
                  setStatus("Key copied.");
                } catch {
                  setError("Copy the key from the text field.");
                }
              }}
            >
              Copy key
            </Button>
            <Button
              variant="outline"
              class="secondary"
              onClick={() => setCreated("")}
            >
              Dismiss
            </Button>
          </div>
        </section>
      </Show>
      <Show when={error() && !revoke()}>
        <p role="alert" class="mt-3">
          {error()}
        </p>
      </Show>
      <p role="status" class="mt-3">
        {status()}
      </p>
      <ul class="divide-y divide-stone-300">
        <For each={keys()} fallback={<li>No compile keys.</li>}>
          {(key) => (
            <li class="flex items-center justify-between gap-3 py-3">
              <div>
                <p class="font-medium">{key.label}</p>
                <p class="text-sm">
                  Ends in <code>{key.suffix}</code>
                </p>
              </div>
              <Button
                variant="outline"
                class="secondary"
                aria-label={`Revoke ${key.label}`}
                disabled={pending()}
                onClick={() => {
                  setError("");
                  setRevoke(key);
                }}
              >
                Revoke
              </Button>
            </li>
          )}
        </For>
      </ul>
      <AlertDialog
        open={Boolean(revoke())}
        onOpenChange={(open) => {
          if (!open && !pending()) setRevoke(undefined);
        }}
      >
        <AlertDialogBackdrop />
        <Show when={revoke()} keyed>
          {(key) => (
            <AlertDialogContent class="border-control bg-background text-foreground rounded-xl border p-5 shadow-xl">
              <AlertDialogTitle class="text-lg font-semibold">
                Revoke {key.label}?
              </AlertDialogTitle>
              <AlertDialogDescription class="mt-2">
                Editors and CI jobs using this key will need a new one.
              </AlertDialogDescription>
              <Show when={error()}>
                <p role="alert" class="mt-2">
                  {error()}
                </p>
              </Show>
              <div class="mt-4 flex gap-2">
                <AlertDialogClose class="secondary" disabled={pending()}>
                  Cancel
                </AlertDialogClose>
                <Button
                  variant="outline"
                  class="primary"
                  disabled={pending()}
                  onClick={() =>
                    change(async () => {
                      await removeCompileKey(key.id);
                      setRevoke(undefined);
                      setCreated("");
                      setStatus("Compile key revoked.");
                    })
                  }
                >
                  Revoke key
                </Button>
              </div>
            </AlertDialogContent>
          )}
        </Show>
      </AlertDialog>
    </SettingsFrame>
  );
}
