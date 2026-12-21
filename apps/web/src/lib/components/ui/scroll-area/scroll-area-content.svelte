<script lang="ts">
  import { ScrollAreaContent as Primitive } from "@ui-sdk/svelte/scroll-area";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class={className} {...rest} />
