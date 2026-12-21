<script lang="ts">
  import { Select as Primitive } from "@ui-sdk/svelte/select";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { value = $bindable(), ...rest }: Props = $props();
</script>

<Primitive bind:value {...rest} />
