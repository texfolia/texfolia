<script lang="ts">
  import { Part, usePart } from "@ui-sdk/svelte/primitive";
  import {
    Resizable,
    ResizableHandle,
    ResizablePanel,
  } from "@ui-sdk/svelte/resizable";
  import { Tabs, TabsList, TabsPanel } from "@ui-sdk/svelte/tabs";

  import type { DockNode, DockPanel } from "#lib/primitives/dock/index.ts";

  import DockGroupActions from "./dock-group-actions.svelte";
  import DockNodeView from "./dock-node-view.svelte";
  import DockPanelSlot from "./dock-panel-slot.svelte";
  import { getDockContext } from "./dock-parts";
  import DockTabItem from "./dock-tab-item.svelte";

  import styles from "./dock.module.css";

  let { node }: { node: DockNode } = $props();

  const ctx = getDockContext();
  let panelToolsHost: HTMLDivElement | null = $state(null);

  const layout = $derived(ctx.getLayout());
  const stacked = $derived(ctx.getStacked());

  const activeGroupPanel = $derived.by((): DockPanel | null => {
    if (node.type !== "group" || !node.activeTab) return null;
    return layout.panels[node.activeTab] ?? null;
  });

  const groupPart = usePart(ctx.handle, "group", () => ({ value: node.id }));
  const dropOverlayPart = usePart(ctx.handle, "drop-overlay", () => ({
    value: node.id,
  }));
</script>

{#snippet emptyGroupContent()}
  <div class="{styles.tabBar} {styles.emptyTabBar}">
    <DockGroupActions groupId={node.id} emptyPane />
  </div>
  <div class={styles.panelStack}>
    <div class={styles.empty}>Drop a tab here or open a file</div>
  </div>
  <Part
    tag="div"
    part={dropOverlayPart}
    props={{ class: styles.dropOverlay }}
  />
{/snippet}

{#snippet groupContent()}
  {#if node.type === "group"}
    <Tabs
      value={node.activeTab ?? undefined}
      onValueChange={(value) => {
        if (value) ctx.handle.api.selectGroupTab(node.id, value);
      }}
      class={styles.tabs}
    >
      <div class={styles.tabBar}>
        <div class={styles.tabStrip}>
          <TabsList aria-label="Open tabs" class={styles.tabList}>
            {#each node.tabs as panelId (panelId)}
              {const panel = $derived(layout.panels[panelId])}
              {#if panel}
                <DockTabItem {panelId} {panel} />
              {/if}
            {/each}
          </TabsList>
        </div>

        <div bind:this={panelToolsHost} class={styles.panelTools}></div>

        <DockGroupActions groupId={node.id} activePanel={activeGroupPanel} />
      </div>

      <div class={styles.panelStack}>
        {#each node.tabs as panelId (panelId)}
          {const panel = $derived(layout.panels[panelId])}
          {#if panel}
            <TabsPanel value={panelId} keepMounted class={styles.panel}>
              <DockPanelSlot
                active={node.activeTab === panelId}
                host={panelToolsHost}
              >
                {@render ctx.getRenderPanel()(panel)}
              </DockPanelSlot>
            </TabsPanel>
          {/if}
        {/each}
      </div>
    </Tabs>
    <Part
      tag="div"
      part={dropOverlayPart}
      props={{ class: styles.dropOverlay }}
    />
  {/if}
{/snippet}

{#if node.type === "split"}
  {const orientation = $derived(stacked ? "vertical" : node.orientation)}
  <Resizable
    {orientation}
    layout={node.sizes}
    onLayoutChange={(sizes) => ctx.handle.api.resizeSplit(node.id, sizes)}
    class={styles.split}
  >
    {#each node.children as child, i (child.id)}
      {#if i > 0}
        <ResizableHandle
          aria-label={orientation === "horizontal"
            ? "Resize columns"
            : "Resize rows"}
          class={styles.splitHandle}
        />
      {/if}
      <ResizablePanel minSize={15} class={styles.splitPanel}>
        <DockNodeView node={child} />
      </ResizablePanel>
    {/each}
  </Resizable>
{:else if node.type === "empty"}
  <Part
    tag="div"
    part={groupPart}
    props={{ class: styles.group, children: emptyGroupContent }}
  />
{:else}
  <Part
    tag="div"
    part={groupPart}
    props={{ class: styles.group, children: groupContent }}
  />
{/if}
