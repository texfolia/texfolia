<script lang="ts">
  import { Drawer as Primitive } from "@ui-sdk/svelte/drawer";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { open = $bindable(), ...rest }: Props = $props();
</script>

<Primitive bind:open {...rest} />
