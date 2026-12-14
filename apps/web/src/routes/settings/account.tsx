import { useHead } from "@solidjs/web";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { createMemo, createSignal, Show } from "solid-js";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { loadSettingsUser } from "#/features/settings/session";
import { SettingsFrame } from "#/features/settings/settings-frame";
import { authClient } from "#/lib/auth/client";

export default function Account() {
  useHead({ tag: "title", props: { children: "Account | Texfolia" } });
  const account = createMemo(() => loadSettingsUser("/settings/account"));
  const [saving, setSaving] = createSignal(false);
  const [status, setStatus] = createSignal("");

  async function save(form: FormData) {
    if (saving()) return;
    const name = String(form.get("name") ?? "").trim();
    const image = String(form.get("image") ?? "").trim();
    if (!name) return;
    setSaving(true);
    setStatus("");
    try {
      const { error } = await authClient.updateUser({
        name,
        image: image || null,
      });
      setStatus(
        error
          ? (error.message ?? "Could not update your profile.")
          : "Profile saved.",
      );
    } catch {
      setStatus("Could not update your profile. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsFrame>
      <h1 class="text-3xl font-semibold">Account</h1>
      <Show when={account()}>
        {(user) => (
          <>
            <p class="text-muted-foreground mt-3">
              Signed in as {user().email}
            </p>
            <form
              class="mt-5 grid max-w-sm gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void save(new FormData(event.currentTarget));
              }}
            >
              <Field class="grid gap-2">
                <FieldLabel>Display name</FieldLabel>
                <Input
                  name="name"
                  class="input"
                  defaultValue={user().name}
                  required
                />
              </Field>
              <Field class="grid gap-2">
                <FieldLabel>Profile image URL</FieldLabel>
                <Input
                  name="image"
                  class="input"
                  type="url"
                  defaultValue={user().image}
                />
              </Field>
              <Button
                variant="outline"
                class="primary"
                type="submit"
                disabled={saving()}
              >
                Save profile
              </Button>
              <p class="text-sm" role="status">
                {status()}
              </p>
            </form>
          </>
        )}
      </Show>
    </SettingsFrame>
  );
}
