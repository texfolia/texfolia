<script lang="ts">
  import type { Snippet } from "svelte";

  import { setPanelToolsHost } from "./dock-parts";

  let {
    active,
    host,
    children,
  }: {
    active: boolean;
    host: HTMLElement | null;
    children: Snippet;
  } = $props();

  setPanelToolsHost(() => (active ? host : null));
</script>

{@render children()}
