<script lang="ts">
  import { invalidate } from "$app/navigation";

  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { agentModels } from "#lib/projects/agent-models.remote.ts";
  import { updateSettings } from "#lib/settings/settings.remote.ts";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  let defaultModelOverride = $state<string | null | undefined>(undefined);
  const defaultModel = $derived(
    defaultModelOverride === undefined
      ? data.settings.ai.defaultModel
      : defaultModelOverride,
  );

  let saving = $state(false);
  let status = $state<{ ok: boolean; text: string } | null>(null);

  const catalog = agentModels();
  const models = $derived([
    { value: "", label: "Use the agent default" },
    ...(catalog.current ?? []),
  ]);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    saving = true;
    status = null;
    try {
      await updateSettings({ ai: { defaultModel: defaultModel ?? "" } });
      await invalidate("app:settings");
      defaultModelOverride = undefined;
      status = { ok: true, text: "AI preferences saved." };
    } catch {
      status = { ok: false, text: "Could not save AI preferences." };
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head><title>AI | Texfolia</title></svelte:head>

<div class="flex flex-col gap-6">
  <header class="flex flex-col gap-1">
    <h1 class="text-xl font-semibold tracking-tight">AI</h1>
    <p class="text-muted-foreground text-[0.8125rem]">
      Choose the default model used for new project agent conversations.
    </p>
  </header>

  <form onsubmit={save} class="flex flex-col gap-5">
    <Frame.Root>
      <Frame.Header>
        <Frame.Title>Assistant</Frame.Title>
      </Frame.Header>
      <Frame.Panel flush>
        <div
          class="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
        >
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="text-sm font-medium">Default AI model</span>
            <span class="text-muted-foreground text-xs">
              Preferred model for new project agent chats.
            </span>
          </div>
          <Select.Root
            value={defaultModel}
            disabled={catalog.loading || Boolean(catalog.error)}
            onValueChange={(next) => {
              defaultModelOverride = typeof next === "string" ? next : null;
            }}
          >
            <Select.Trigger aria-label="Default AI model">
              <Select.Value placeholder="Choose model" />
            </Select.Trigger>
            <Select.Content>
              {#each models as m (m.value)}
                <Select.Item value={m.value} label={m.label}>
                  {m.label}
                </Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
        </div>
      </Frame.Panel>
    </Frame.Root>

    {#if catalog.error || (catalog.ready && !catalog.current?.length)}
      <Alert.Root variant="error">
        <Alert.Description
          >No compatible Workers AI models are available.</Alert.Description
        >
      </Alert.Root>
    {/if}

    {#if status}
      <Alert.Root variant={status.ok ? "success" : "error"}>
        <Alert.Description>{status.text}</Alert.Description>
      </Alert.Root>
    {/if}

    <div>
      <Button type="submit" size="sm" loading={saving}>Save</Button>
    </div>
  </form>
</div>
