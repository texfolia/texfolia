<script lang="ts">
  import { Part, usePart, usePrimitive } from "@ui-sdk/svelte/primitive";
  import type { Snippet } from "svelte";

  import {
    dock,
    type DockLayout,
    type DockPanel,
    emptyDockTarget,
  } from "#lib/primitives/dock/index.ts";

  import DockGroupActions from "./dock-group-actions.svelte";
  import DockNodeView from "./dock-node-view.svelte";
  import { setDockContext } from "./dock-parts";

  import styles from "./dock.module.css";

  let {
    layout,
    onLayoutChange,
    onActivePanelChange,
    stacked = false,
    renderPanel,
    renderTabIcon,
    renderNewMenu,
    empty,
    "aria-label": ariaLabel = "Workspace dock",
    class: className = "",
  }: {
    layout: DockLayout;
    onLayoutChange: (layout: DockLayout) => void;
    onActivePanelChange?: (panelId: string | null) => void;
    stacked?: boolean;
    renderPanel: Snippet<[DockPanel]>;
    renderTabIcon?: Snippet<[DockPanel]>;
    renderNewMenu?: Snippet<[string | undefined]>;
    empty?: Snippet;
    "aria-label"?: string;
    class?: string;
  } = $props();

  const id = $props.id();
  const handle = usePrimitive(dock, () => ({
    id,
    layout,
    onLayoutChange: (next) => onLayoutChange(next),
    onActivePanelChange,
  }));

  setDockContext({
    handle,
    getLayout: () => layout,
    getStacked: () => stacked,
    getRenderPanel: () => renderPanel,
    getRenderTabIcon: () => renderTabIcon,
    getRenderNewMenu: () => renderNewMenu,
  });

  const rootPart = usePart(handle, "root");
  const emptyOverlayPart = usePart(handle, "drop-overlay", () => ({
    value: emptyDockTarget,
  }));
</script>

{#snippet dockBody()}
  {#if layout.root}
    <DockNodeView node={layout.root} />
  {:else}
    {#if renderNewMenu}
      <div class="{styles.tabBar} {styles.emptyTabBar}">
        <DockGroupActions />
      </div>
    {/if}
    <div class={styles.panelStack}>
      <div class={styles.empty}>
        {#if empty}
          {@render empty()}
        {:else}
          No open panels
        {/if}
      </div>
    </div>
    <Part
      tag="div"
      part={emptyOverlayPart}
      props={{ class: styles.dropOverlay }}
    />
  {/if}
{/snippet}

<Part
  tag="div"
  part={rootPart}
  props={{
    "aria-label": ariaLabel,
    class: `${styles.root} ${className}`.trim(),
    children: dockBody,
  }}
/>
