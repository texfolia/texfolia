<script lang="ts">
  import { CommandGroupLabel as Primitive } from "@ui-sdk/svelte/command";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class={className} {...rest} />
