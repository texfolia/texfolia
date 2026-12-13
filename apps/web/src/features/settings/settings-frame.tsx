import type { ParentProps } from "solid-js";

import { AppShell } from "#/components/sidebar/app-sidebar";
import { SettingsSidebar } from "#/features/settings/settings-sidebar";

export function SettingsFrame(props: ParentProps) {
  return (
    <AppShell sidebar={<SettingsSidebar />} class="overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl px-6 py-12">{props.children}</div>
    </AppShell>
  );
}
