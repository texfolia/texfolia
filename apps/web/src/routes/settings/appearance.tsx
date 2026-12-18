import { useHead } from "@solidjs/web";

import { UserSettingsPage } from "~/components/settings/user-settings-page";

export default function AppearanceRoute() {
  useHead({ tag: "title", props: { children: "Appearance | Texfolia" } });
  return <UserSettingsPage page="appearance" />;
}
