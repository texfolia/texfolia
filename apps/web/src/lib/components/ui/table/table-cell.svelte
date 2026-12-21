<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    class?: string;
    children?: Snippet;
    [key: string]: unknown;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<td data-slot="table-cell" class={className} {...rest}>
  {@render children?.()}
</td>
