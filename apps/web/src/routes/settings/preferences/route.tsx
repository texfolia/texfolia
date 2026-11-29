import { createFileRoute } from "@tanstack/react-router";

import { PreferencesPage } from "#/routes/settings/preferences/-components/preferences-page";

export const Route = createFileRoute("/settings/preferences")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { section?: "shortcuts" } => ({
    section: search.section === "shortcuts" ? "shortcuts" : undefined,
  }),
  component: PreferencesPage,
});
