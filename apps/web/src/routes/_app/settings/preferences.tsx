import { createFileRoute } from "@tanstack/react-router";
import * as v from "valibot";

import { preferenceSections } from "#lib/components/settings/preference-sections.ts";
import { PreferencesSettings } from "#lib/components/settings/preferences-settings.tsx";

export const Route = createFileRoute("/_app/settings/preferences")({
  validateSearch: v.object({
    section: v.optional(
      v.fallback(v.picklist(["compile", "spelling"]), "compile"),
    ),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => preferenceSections[deps.section ?? "editor"].title,
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData} | Texfolia` }],
  }),
  component: PreferencesPage,
});

function PreferencesPage() {
  const { section = "editor" } = Route.useSearch();
  return <PreferencesSettings section={section} />;
}
