<script lang="ts">
  import { MenuGroupLabel as Primitive } from "@ui-sdk/svelte/menu";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class={className} {...rest} />
