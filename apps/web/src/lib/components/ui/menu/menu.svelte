<script lang="ts">
  import { Menu as Primitive } from "@ui-sdk/svelte/menu";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { open = $bindable(), ...rest }: Props = $props();
</script>

<Primitive bind:open {...rest} />
