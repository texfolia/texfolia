<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    class?: string;
    children?: Snippet;
    [key: string]: unknown;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<caption data-slot="table-caption" class={className} {...rest}>
  {@render children?.()}
</caption>
