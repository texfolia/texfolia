import { createFileRoute } from "@tanstack/react-router";

import { AiSettingsPage } from "#/components/settings/ai/ai-settings-page";
import { getAccountAiSettings } from "#/lib/settings/account-settings.functions";

export const Route = createFileRoute("/settings/ai")({
  loader: () => getAccountAiSettings(),
  component: AiSettingsPage,
});
