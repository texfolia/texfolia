<script lang="ts">
  import { page } from "$app/state";
  import { Switch, SwitchThumb } from "@ui-sdk/svelte/switch";

  import Button from "#lib/components/ui/button.svelte";

  import type { PageData } from "./$types";

  import settingsStyles from "#lib/components/settings/settings.module.css";

  let { data }: { data: PageData } = $props();

  const section = $derived(page.url.searchParams.get("section") ?? "editor");

  // svelte-ignore state_referenced_locally
  let keymap = $state(data.preferences.keymap);
  // svelte-ignore state_referenced_locally
  let fontSize = $state(data.preferences.fontSize);
  // svelte-ignore state_referenced_locally
  let wrapLines = $state(data.preferences.wrapLines);
  // svelte-ignore state_referenced_locally
  let lintDelay = $state(data.preferences.lintDelay);
  // svelte-ignore state_referenced_locally
  let defaultEngine = $state(data.preferences.defaultEngine);
  // svelte-ignore state_referenced_locally
  let autoCompile = $state(data.preferences.autoCompile);
  // svelte-ignore state_referenced_locally
  let autoCompileDelay = $state(data.preferences.autoCompileDelay);
  // svelte-ignore state_referenced_locally
  let spellingLanguage = $state(data.preferences.spellingLanguage);
  // svelte-ignore state_referenced_locally
  let spellingGrammar = $state(data.preferences.spellingGrammar);

  let saving = $state(false);
  let saved = $state(false);
  let error = $state("");

  const title = $derived(
    section === "compile"
      ? "Compile"
      : section === "spelling"
        ? "Spelling and grammar"
        : "Editor",
  );

  async function save(event: SubmitEvent) {
    event.preventDefault();
    saving = true;
    saved = false;
    error = "";
    try {
      const res = await fetch("/api/account/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          editor: { keymap, fontSize, wrapLines, lintDelay },
          compile: { defaultEngine, autoCompile, autoCompileDelay },
          spelling: { language: spellingLanguage, grammar: spellingGrammar },
        }),
      });
      if (!res.ok) {
        error = "Could not save preferences.";
      } else {
        saved = true;
      }
    } catch {
      error = "Could not save preferences.";
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head><title>{title} | Texfolia</title></svelte:head>

<div class={settingsStyles.page}>
  <header class={settingsStyles.header}>
    <h1 class="text-xl font-semibold tracking-tight">{title}</h1>
  </header>

  {#if error}
    <p role="alert" class="text-destructive mb-4 text-sm">{error}</p>
  {/if}

  <form onsubmit={save} class={settingsStyles.stack}>
    {#if section === "compile"}
      <section class={settingsStyles.group}>
        <h2>Compilation</h2>
        <div class={settingsStyles.items}>
          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">Default TeX engine</p>
              <p class="text-muted-foreground text-xs">
                Used for new projects unless overridden in texfolia.toml.
              </p>
            </div>
            <select
              aria-label="Default TeX engine"
              bind:value={defaultEngine}
              onchange={() => {
                saved = false;
              }}
              class="border-border bg-background h-8 rounded-md border px-2 text-xs"
            >
              <option value="pdflatex">pdfLaTeX</option>
              <option value="xelatex">XeLaTeX</option>
              <option value="lualatex">LuaLaTeX</option>
              <option value="tectonic">Tectonic</option>
            </select>
          </div>

          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">Auto-compile on save</p>
              <p class="text-muted-foreground text-xs">
                Automatically recompile the PDF after saving edits.
              </p>
            </div>
            <Switch
              bind:checked={autoCompile}
              aria-label="Auto-compile on save"
              onCheckedChange={() => {
                saved = false;
              }}
            >
              <SwitchThumb />
            </Switch>
          </div>

          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">Auto-compile delay (ms)</p>
              <p class="text-muted-foreground text-xs">
                Wait time after typing pauses before triggering a build.
              </p>
            </div>
            <input
              type="number"
              min="300"
              max="10000"
              step="100"
              aria-label="Auto-compile delay"
              bind:value={autoCompileDelay}
              oninput={() => {
                saved = false;
              }}
              class="border-border bg-background h-8 w-24 rounded-md border px-2 text-xs tabular-nums"
            />
          </div>
        </div>
      </section>
    {:else if section === "spelling"}
      <section class={settingsStyles.group}>
        <h2>Spelling and grammar</h2>
        <div class={settingsStyles.items}>
          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">Dictionary language</p>
              <p class="text-muted-foreground text-xs">
                Language used for prose spell checking in LaTeX documents.
              </p>
            </div>
            <select
              aria-label="Dictionary language"
              bind:value={spellingLanguage}
              onchange={() => {
                saved = false;
              }}
              class="border-border bg-background h-8 rounded-md border px-2 text-xs"
            >
              <option value="en-US">English (US)</option>
              <option value="en-GB">English (UK)</option>
              <option value="en-CA">English (Canada)</option>
              <option value="en-AU">English (Australia)</option>
              <option value="off">Off</option>
            </select>
          </div>

          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">Grammar checks</p>
              <p class="text-muted-foreground text-xs">
                Highlight grammar and style suggestions in prose paragraphs.
              </p>
            </div>
            <Switch
              bind:checked={spellingGrammar}
              aria-label="Grammar checks"
              onCheckedChange={() => {
                saved = false;
              }}
            >
              <SwitchThumb />
            </Switch>
          </div>
        </div>
      </section>
    {:else}
      <section class={settingsStyles.group}>
        <h2>Editor</h2>
        <div class={settingsStyles.items}>
          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">Keymap</p>
              <p class="text-muted-foreground text-xs">
                Keyboard binding preset for the source editor.
              </p>
            </div>
            <select
              aria-label="Keymap"
              bind:value={keymap}
              onchange={() => {
                saved = false;
              }}
              class="border-border bg-background h-8 rounded-md border px-2 text-xs"
            >
              <option value="default">Default</option>
              <option value="vim">Vim</option>
            </select>
          </div>

          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">Font size (px)</p>
              <p class="text-muted-foreground text-xs">
                Editor monospace font size ({fontSize}px).
              </p>
            </div>
            <input
              type="number"
              min="11"
              max="24"
              step="0.5"
              aria-label="Font size"
              bind:value={fontSize}
              oninput={() => {
                saved = false;
              }}
              class="border-border bg-background h-8 w-20 rounded-md border px-2 text-xs tabular-nums"
            />
          </div>

          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">Word wrap</p>
              <p class="text-muted-foreground text-xs">
                Wrap long lines inside the source editor viewport.
              </p>
            </div>
            <Switch
              bind:checked={wrapLines}
              aria-label="Word wrap"
              onCheckedChange={() => {
                saved = false;
              }}
            >
              <SwitchThumb />
            </Switch>
          </div>

          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">Lint delay (ms)</p>
              <p class="text-muted-foreground text-xs">
                Debounce interval for live LaTeX diagnostics.
              </p>
            </div>
            <input
              type="number"
              min="50"
              max="2000"
              step="50"
              aria-label="Lint delay"
              bind:value={lintDelay}
              oninput={() => {
                saved = false;
              }}
              class="border-border bg-background h-8 w-24 rounded-md border px-2 text-xs tabular-nums"
            />
          </div>
        </div>
      </section>
    {/if}

    <div class="flex items-center gap-3">
      <Button type="submit" disabled={saving}>
        {saving ? "Saving…" : "Save preferences"}
      </Button>
      {#if saved}
        <p class="text-success text-xs" role="status">Preferences saved.</p>
      {/if}
    </div>
  </form>
</div>
