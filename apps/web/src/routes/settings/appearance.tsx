import { useHead } from "@solidjs/web";
import { createMemo, Show } from "solid-js";

import { useTheme } from "~/features/editor/themes/theme-provider";
import { AppearancePage } from "~/features/settings/appearance-page";
import { loadSettingsUser } from "~/features/settings/session";
import { SettingsFrame } from "~/features/settings/settings-frame";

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
