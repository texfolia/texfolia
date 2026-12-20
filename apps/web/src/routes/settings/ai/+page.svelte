<script lang="ts">
  import Button from "#lib/components/ui/button.svelte";

  import type { PageData } from "./$types";

  import settingsStyles from "#lib/components/settings/settings.module.css";

  let { data }: { data: PageData } = $props();

  // svelte-ignore state_referenced_locally
  let defaultModel = $state(data.defaultModel);
  let saving = $state(false);
  let status = $state("");

  const models = [
    { id: "", label: "Use the agent default" },
    { id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5" },
    { id: "gpt-4.1", label: "GPT-4.1" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
  ];

  async function save(e: SubmitEvent) {
    e.preventDefault();
    saving = true;
    status = "";
    try {
      const res = await fetch("/api/account/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ai: { defaultModel } }),
      });
      status = res.ok
        ? "AI preferences saved."
        : "Could not save AI preferences.";
    } catch {
      status = "Could not save AI preferences.";
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head><title>AI | Texfolia</title></svelte:head>

<div class={settingsStyles.page}>
  <header class={settingsStyles.header}>
    <h1 class="text-xl font-semibold tracking-tight">AI</h1>
  </header>

  <form onsubmit={save} class={settingsStyles.stack}>
    <section class={settingsStyles.group}>
      <h2>Assistant</h2>
      <div class={settingsStyles.items}>
        <div class={settingsStyles.item}>
          <div>
            <p class="font-medium">Default AI model</p>
            <p class="text-muted-foreground text-xs">
              Preferred model for new project agent chats.
            </p>
          </div>
          <select
            aria-label="Default AI model"
            bind:value={defaultModel}
            class="border-border bg-background h-8 rounded-md border px-2 text-xs"
          >
            {#each models as m (m.id)}
              <option value={m.id}>{m.label}</option>
            {/each}
          </select>
        </div>
      </div>
    </section>

    <div class="flex items-center gap-3">
      <Button type="submit" disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </Button>
      {#if status}
        <p class="text-muted-foreground text-xs" role="status">{status}</p>
      {/if}
    </div>
  </form>
</div>
