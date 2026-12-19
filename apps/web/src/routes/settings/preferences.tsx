import { useHead } from "@solidjs/web";

import { UserSettingsPage } from "~/layouts/user-settings-page";

export default function PreferencesRoute() {
  useHead({ tag: "title", props: { children: "Preferences | Texfolia" } });
  return <UserSettingsPage page="preferences" />;
}
