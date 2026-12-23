import { createFileRoute } from "@tanstack/react-router";

import { AppearanceSettings } from "#lib/components/settings/appearance-settings.tsx";

export const Route = createFileRoute("/_app/settings/appearance")({
  head: () => ({ meta: [{ title: "Appearance | Texfolia" }] }),
  component: AppearanceSettings,
});
