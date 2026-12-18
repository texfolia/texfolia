import { useHead } from "@solidjs/web";

import { UserSettingsPage } from "~/components/settings/user-settings-page";

export default function PreferencesRoute() {
  useHead({ tag: "title", props: { children: "Preferences | Texfolia" } });
  return <UserSettingsPage page="preferences" />;
}
