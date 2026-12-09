import { createFileRoute } from "@tanstack/react-router";

import { clientLazy } from "#/lib/client-lazy";

const PreferencesPage = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (
          await import("#/routes/settings/preferences/-components/preferences-page")
        ).PreferencesPage,
);

export const Route = createFileRoute("/settings/preferences")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { section?: "shortcuts" } => ({
    section: search.section === "shortcuts" ? "shortcuts" : undefined,
  }),
  component: PreferencesPage,
});
