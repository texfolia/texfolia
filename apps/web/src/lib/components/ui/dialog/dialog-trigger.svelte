<script lang="ts">
  import { DialogTrigger as Primitive } from "@ui-sdk/svelte/dialog";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class={className} {...rest} />
