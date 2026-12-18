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
import { Input } from "@ui-sdk/solid/input";
import { createMemo, createSignal, For, Show } from "solid-js";

import { SettingsFrame } from "~/components/settings/settings-frame";
import { Button } from "~/components/ui/button";
import {
  addCompileKey,
  loadCompileKeys,
  removeCompileKey,
} from "~/data/settings/compile-keys";

import styles from "~/components/settings/settings.module.css";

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
    <SettingsFrame title="Compile keys">
      <section class={styles.panel}>
        <p class="text-muted-foreground text-sm">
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
          class="flex flex-wrap items-end gap-3"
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
          <Field class="grid min-w-0 flex-1 basis-48 gap-2">
            <FieldLabel>Key name</FieldLabel>
            <Input name="label" maxlength={80} autocomplete="off" required />
          </Field>
          <Button type="submit" disabled={pending()}>
            Create key
          </Button>
        </form>
      </section>
      <Show when={created()}>
        <section class={styles.panel}>
          <Field class="grid gap-1">
            <FieldLabel>
              Copy this key now. Texfolia shows it only once.
            </FieldLabel>
            <Input class="font-mono" value={created()} readonly />
          </Field>
          <div class="flex gap-2">
            <Button
              variant="outline"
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
            <Button variant="outline" onClick={() => setCreated("")}>
              Dismiss
            </Button>
          </div>
        </section>
      </Show>
      <Show when={error() && !revoke()}>
        <p role="alert">{error()}</p>
      </Show>
      <p role="status">{status()}</p>
      <section class={styles.group}>
        <h2>Active keys</h2>
        <ul class={styles.items}>
          <For each={keys()} fallback={<li>No compile keys.</li>}>
            {(key) => (
              <li>
                <div>
                  <p class="font-medium">{key.label}</p>
                  <p class="text-muted-foreground text-sm">
                    Starts <code>{key.start}…</code>
                  </p>
                </div>
                <Button
                  variant="outline"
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
      </section>
      <AlertDialog
        open={Boolean(revoke())}
        onOpenChange={(open) => {
          if (!open && !pending()) setRevoke(undefined);
        }}
      >
        <AlertDialogBackdrop />
        <Show when={revoke()} keyed>
          {(key) => (
            <AlertDialogContent class="border-control bg-background text-foreground rounded-lg border p-5 shadow-xl">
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
                <AlertDialogClose disabled={pending()}>Cancel</AlertDialogClose>
                <Button
                  data-agent-confirm="Revokes this compile key for every editor and CI job using it"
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
