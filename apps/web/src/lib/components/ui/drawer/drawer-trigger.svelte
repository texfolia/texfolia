<script lang="ts">
  import { DrawerTrigger as Primitive } from "@ui-sdk/svelte/drawer";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class={className} {...rest} />
