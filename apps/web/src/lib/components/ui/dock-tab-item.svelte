<script lang="ts">
  import { X } from "@lucide/svelte";
  import { Button as UiButton } from "@ui-sdk/svelte/button";
  import { Part, usePart } from "@ui-sdk/svelte/primitive";
  import { TabsTab } from "@ui-sdk/svelte/tabs";

  import type { DockPanel } from "#lib/primitives/dock/index.ts";

  import { getDockContext } from "./dock-parts";

  import styles from "./dock.module.css";

  let { panel }: { panel: DockPanel } = $props();

  const ctx = getDockContext();
  const tabDragPart = usePart(ctx.handle, "tab-drag", () => ({
    value: panel.id,
  }));

  const displayTitle = $derived(panel.title.split("/").pop() || panel.title);
</script>

{#snippet tabContent()}
  <TabsTab
    value={panel.id}
    title={panel.title}
    ondblclick={(e) => ctx.handle.api.keepPanel(panel.id, e)}
    onauxclick={(e) => {
      if (e.button === 1) {
        e.preventDefault();
        ctx.handle.api.closePanel(panel.id, e);
      }
    }}
    onkeydown={(e) => {
      if (e.key === "Delete") {
        e.preventDefault();
        ctx.handle.api.closePanel(panel.id, e);
      }
    }}
  >
    {#if ctx.getRenderTabIcon()}
      {@render ctx.getRenderTabIcon()?.(panel)}
    {/if}
    <span class={styles.tabTitle} data-preview={panel.preview ? "" : undefined}>
      {displayTitle}
    </span>
  </TabsTab>
  <UiButton
    type="button"
    tabindex={-1}
    class={styles.tabClose}
    aria-label="Close {panel.title}"
    data-dock-no-drag=""
    onclick={(e) => {
      e.stopPropagation();
      ctx.handle.api.closePanel(panel.id, e);
    }}
  >
    <X aria-hidden="true" />
  </UiButton>
{/snippet}

<Part
  tag="div"
  part={tabDragPart}
  props={{ class: styles.tab, children: tabContent }}
/>
