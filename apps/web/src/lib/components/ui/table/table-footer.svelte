<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    class?: string;
    children?: Snippet;
    [key: string]: unknown;
  }

  let { class: className = "", children, ...rest }: Props = $props();
</script>

<tfoot data-slot="table-footer" class={className} {...rest}>
  {@render children?.()}
</tfoot>
