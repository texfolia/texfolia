<script lang="ts">
  import { X } from "@lucide/svelte";
  import { Button as UiButton } from "@ui-sdk/svelte/button";
  import { Part, usePart } from "@ui-sdk/svelte/primitive";
  import { TabsTab } from "@ui-sdk/svelte/tabs";

  import type { DockPanel } from "#lib/primitives/dock/index.ts";

  import { getDockContext } from "./dock-parts";

  import styles from "./dock.module.css";

  let { panelId, panel }: { panelId: string; panel: DockPanel | undefined } =
    $props();

  const ctx = getDockContext();
  const tabDragPart = usePart(ctx.handle, "tab-drag", () => ({
    value: panelId,
  }));

  const title = $derived(panel?.title ?? "");
  const displayTitle = $derived(title.split("/").pop() || title);
</script>

{#snippet tabContent()}
  <TabsTab
    value={panelId}
    {title}
    ondblclick={(e) => ctx.handle.api.keepPanel(panelId, e)}
    onauxclick={(e) => {
      if (e.button === 1) {
        e.preventDefault();
        ctx.handle.api.closePanel(panelId, e);
      }
    }}
    onkeydown={(e) => {
      if (e.key === "Delete") {
        e.preventDefault();
        ctx.handle.api.closePanel(panelId, e);
      }
    }}
  >
    {#if panel && ctx.getRenderTabIcon()}
      {@render ctx.getRenderTabIcon()?.(panel)}
    {/if}
    <span
      class={styles.tabTitle}
      data-preview={panel?.preview ? "" : undefined}
    >
      {displayTitle}
    </span>
  </TabsTab>
  <UiButton
    type="button"
    tabindex={-1}
    class={styles.tabClose}
    aria-label="Close {title}"
    data-dock-no-drag=""
    onclick={(e) => {
      e.stopPropagation();
      ctx.handle.api.closePanel(panelId, e);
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
