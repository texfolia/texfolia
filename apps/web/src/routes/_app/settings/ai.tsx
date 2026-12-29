import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";

import {
  SettingsItem,
  SettingsPage,
  SettingsSection,
} from "#lib/components/settings/settings-ui.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { OptionSelect, optionsOf } from "#lib/components/ui/option-select.tsx";
import {
  agentAccessModes,
  agentActions,
  agentDecisions,
  agentPermissions,
} from "#lib/projects/agent-settings.ts";
import { agentModelsQuery } from "#lib/projects/agent.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import {
  useSettings,
  useSettingsChange,
} from "#lib/settings/viewer.functions.ts";

export const Route = createFileRoute("/_app/settings/ai")({
  head: () => ({ meta: [{ title: "AI | Texfolia" }] }),
  component: AiPage,
});

const accessOptions = optionsOf(agentAccessModes);
const decisionOptions = optionsOf(agentDecisions);
const actionOptions = optionsOf(agentActions);

function AiPage() {
  const saved = useSettings().ai;
  const [draft, setDraft] = useState(saved);
  const catalog = useQuery(agentModelsQuery);
  const save = useSettingsChange();
  // What the access mode allows, which is also where a custom one starts.
  const permissions = agentPermissions(draft);

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate({ ai: { ...draft, permissions } });
  }

  return (
    <SettingsPage
      title="AI"
      description="Choose the default model and what agents may do in your projects."
    >
      <form onSubmit={submit} className="flex flex-col gap-5">
        <SettingsSection title="Assistant" flush>
          <SettingsItem
            title="Default AI model"
            detail={
              catalog.isError || catalog.data?.length === 0 ? (
                <span role="alert" className="text-destructive">
                  No compatible Workers AI models are available.
                </span>
              ) : (
                "Preferred model for new project agent chats."
              )
            }
          >
            <OptionSelect
              aria-label="Default AI model"
              placeholder="Choose model"
              className="w-60 max-w-full"
              disabled={!catalog.isSuccess}
              options={[
                { value: "", label: "Use the agent default" },
                ...(catalog.data ?? []),
              ]}
              value={draft.defaultModel}
              onValueChange={(defaultModel) =>
                setDraft({ ...draft, defaultModel })
              }
            />
          </SettingsItem>
        </SettingsSection>

        <SettingsSection title="Agent access" flush>
          <SettingsItem
            title="Access"
            detail="Agents never get more access than your role in the project."
          >
            <OptionSelect
              aria-label="Agent access"
              options={accessOptions}
              value={draft.access}
              onValueChange={(access) =>
                setDraft({ ...draft, access, permissions })
              }
            />
          </SettingsItem>
          {actionOptions.map(({ value: action, label }) => (
            <div
              key={action}
              className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-2.5"
            >
              <span className="text-sm">{label}</span>
              <OptionSelect
                size="sm"
                aria-label={label}
                options={decisionOptions}
                value={permissions[action]}
                onValueChange={(decision) =>
                  setDraft({
                    ...draft,
                    access: "custom",
                    permissions: { ...permissions, [action]: decision },
                  })
                }
              />
            </div>
          ))}
        </SettingsSection>

        <div className="flex items-start gap-3">
          <Button type="submit" size="sm" loading={save.isPending}>
            Save
          </Button>
          <Alert.Message variant="error">
            {save.isError &&
              requestErrorMessage(save.error, "Could not save AI preferences.")}
          </Alert.Message>
          <Alert.Message variant="success">
            {save.isSuccess && "AI preferences saved."}
          </Alert.Message>
        </div>
      </form>
    </SettingsPage>
  );
}
