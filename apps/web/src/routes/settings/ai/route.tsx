import { createFileRoute } from "@tanstack/react-router";

import { clientLazy } from "#/lib/client-lazy";
import { getAccountAiSettings } from "#/lib/settings/account-settings.functions";

const AiSettingsPage = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (await import("#/routes/settings/ai/-components/ai-settings-page"))
          .AiSettingsPage,
);

export const Route = createFileRoute("/settings/ai")({
  loader: () => getAccountAiSettings(),
  component: AiSettingsPage,
});
