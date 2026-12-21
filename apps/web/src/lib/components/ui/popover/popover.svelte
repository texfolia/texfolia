<script lang="ts">
  import { Popover as Primitive } from "@ui-sdk/svelte/popover";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { open = $bindable(), ...rest }: Props = $props();
</script>

<Primitive bind:open {...rest} />
