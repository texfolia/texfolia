<script lang="ts">
  import { Columns2, Plus, Rows2, X } from "@lucide/svelte";
  import { Button as UiButton } from "@ui-sdk/svelte/button";
  import {
    Menu,
    MenuContent,
    MenuItem,
    MenuItemIcon,
    MenuTrigger,
  } from "@ui-sdk/svelte/menu";

  import { getDockContext } from "./dock-parts.ts";
  import type { DockPanel, DockSplitDirection } from "./index.ts";

  import menuStyles from "../menu/menu.module.css";
  import styles from "./dock.module.css";

  let {
    groupId,
    activePanel = null,
    emptyPane = false,
  }: {
    groupId?: string;
    activePanel?: DockPanel | null;
    emptyPane?: boolean;
  } = $props();

  const ctx = getDockContext();

  function split(direction: DockSplitDirection, event?: Event) {
    if (!activePanel) return;
    ctx.handle.api.splitPanel(activePanel.id, direction, event);
  }
</script>

<div class={styles.tabActions}>
  {#if ctx.getRenderNewMenu()}
    <Menu>
      <MenuTrigger
        aria-label="New tab or file"
        title="New"
        class={styles.tabTool}
        data-dock-no-drag=""
      >
        <Plus size={15} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end" class={menuStyles.content}>
        {@render ctx.getRenderNewMenu()?.(groupId)}
      </MenuContent>
    </Menu>
  {/if}

  {#if activePanel}
    <Menu>
      <MenuTrigger
        aria-label="Split pane"
        title="Split pane"
        class={styles.tabTool}
        data-dock-no-drag=""
      >
        <Columns2 size={14} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="end" class={menuStyles.content}>
        <MenuItem
          value="right"
          disabled={ctx.getStacked()}
          onSelect={(e) => split("right", e)}
        >
          <MenuItemIcon><Columns2 size={14} aria-hidden="true" /></MenuItemIcon>
          Split right
        </MenuItem>
        <MenuItem value="bottom" onSelect={(e) => split("bottom", e)}>
          <MenuItemIcon><Rows2 size={14} aria-hidden="true" /></MenuItemIcon>
          Split down
        </MenuItem>
      </MenuContent>
    </Menu>
  {/if}

  {#if emptyPane && groupId}
    <UiButton
      class={styles.tabTool}
      aria-label="Close empty pane"
      title="Close pane"
      data-dock-no-drag=""
      onclick={() => ctx.handle.api.closeEmptyPane(groupId)}
    >
      <X size={14} aria-hidden="true" />
    </UiButton>
  {/if}
</div>
