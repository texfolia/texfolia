import { useLocation } from "@solidjs/router";
import { createMemo, Show } from "solid-js";

import {
  SidebarProvider,
  SidebarInset,
  SidebarTrigger,
} from "~/components/ui/sidebar";
import { loadSettingsUser } from "~/data/session";

import {
  SettingsSidebar,
  preferenceSection,
} from "../components/settings/settings-sidebar";
import { SettingsWorkspace } from "../components/settings/settings-workspace";

export function UserSettingsPage(props: {
  page: "appearance" | "preferences";
}) {
  const location = useLocation();
  const user = createMemo(() => loadSettingsUser(`/settings/${props.page}`));
  return (
    <SidebarProvider label="Settings">
      <SettingsSidebar />
      <SidebarInset>
        <header class="flex h-12 shrink-0 items-center gap-2 px-3 md:hidden">
          <SidebarTrigger />
          <h1 class="text-sm font-semibold">Settings</h1>
        </header>
        <Show when={user()}>
          <SettingsWorkspace
            pageSection={
              props.page === "appearance"
                ? "appearance"
                : preferenceSection(location.search)
            }
          />
        </Show>
      </SidebarInset>
    </SidebarProvider>
  );
}
