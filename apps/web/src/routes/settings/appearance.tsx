import { useHead } from "@solidjs/web";
import { createMemo, Show } from "solid-js";

import { AppearancePage } from "~/components/settings/appearance-page";
import { SettingsFrame } from "~/components/settings/settings-frame";
import { loadSettingsUser } from "~/data/settings/session";
import { useTheme } from "~/providers/theme-provider";

export default function AppearanceRoute() {
  useHead({ tag: "title", props: { children: "Appearance | Texfolia" } });
  const { store } = useTheme();
  const user = createMemo(() => loadSettingsUser("/settings/appearance"));
  return (
    <SettingsFrame title="Appearance">
      <Show
        when={user() && store()}
        keyed
        fallback={<p role="status">Loading appearance…</p>}
      >
        {(account) => <AppearancePage store={account} />}
      </Show>
    </SettingsFrame>
  );
}
