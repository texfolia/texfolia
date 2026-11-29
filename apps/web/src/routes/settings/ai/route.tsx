import { createFileRoute } from "@tanstack/react-router";

import { getAccountAiSettings } from "#/lib/settings/account-settings.functions";
import { AiSettingsPage } from "#/routes/settings/ai/-components/ai-settings-page";

export const Route = createFileRoute("/settings/ai")({
  loader: () => getAccountAiSettings(),
  component: AiSettingsPage,
});
