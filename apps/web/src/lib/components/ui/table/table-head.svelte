<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    class?: string;
    children?: Snippet;
    [key: string]: unknown;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<th data-slot="table-head" class={className} {...rest}>
  {@render children?.()}
</th>
