import { useHead } from "@solidjs/web";
import { Input } from "@ui-sdk/solid/input";
import { createMemo, createSignal, Show } from "solid-js";

import {
  SettingsFrame,
  SettingsGroup,
  SettingsItem,
} from "~/components/settings/settings-frame";
import { Button } from "~/components/ui/button";
import { loadSettingsUser } from "~/data/settings/session";
import { authClient } from "~/lib/auth/client";

import styles from "~/components/settings/settings.module.css";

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
    <SettingsFrame title="Account">
      <Show when={account()}>
        {(user) => (
          <form
            class={styles.stack}
            onSubmit={(event) => {
              event.preventDefault();
              void save(new FormData(event.currentTarget));
            }}
          >
            <SettingsGroup title="Profile">
              <div class={[styles.item, "flex-wrap"]}>
                <span class="font-medium">Email</span>
                <span class="text-muted-foreground">{user().email}</span>
              </div>
              <SettingsItem label="Display name">
                <Input name="name" defaultValue={user().name} required />
              </SettingsItem>
              <SettingsItem label="Profile image URL">
                <Input name="image" type="url" defaultValue={user().image} />
              </SettingsItem>
            </SettingsGroup>
            <div class={styles.actions}>
              <p role="status">{status()}</p>
              <Button type="submit" disabled={saving()}>
                Save profile
              </Button>
            </div>
          </form>
        )}
      </Show>
    </SettingsFrame>
  );
}
