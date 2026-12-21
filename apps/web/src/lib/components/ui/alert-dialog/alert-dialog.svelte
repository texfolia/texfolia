<script lang="ts">
  import { AlertDialog as Primitive } from "@ui-sdk/svelte/alert-dialog";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { open = $bindable(), ...rest }: Props = $props();
</script>

<Primitive bind:open {...rest} />
