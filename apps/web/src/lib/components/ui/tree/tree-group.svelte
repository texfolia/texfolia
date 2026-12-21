<script lang="ts">
  import { TreeGroup as Primitive } from "@ui-sdk/svelte/tree";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class={className} {...rest} />
