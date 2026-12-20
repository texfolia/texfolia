<script lang="ts">
  import type { Snippet } from "svelte";

  import { getPanelToolsHost } from "./dock-parts";

  let { children }: { children: Snippet } = $props();

  const getHost = getPanelToolsHost();
  let container: HTMLDivElement | undefined = $state();

  $effect(() => {
    const host = getHost?.();
    const el = container;
    if (!host || !el) return;
    host.appendChild(el);
    return () => {
      if (el.parentNode === host) {
        host.removeChild(el);
      }
    };
  });
</script>

<div bind:this={container} class="contents">
  {@render children()}
</div>
