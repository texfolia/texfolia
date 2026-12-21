<script lang="ts">
  import { MenuItem as Primitive } from "@ui-sdk/svelte/menu";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive> & {
    variant?: "default" | "destructive";
  };

  let { variant, class: className = "", ...rest }: Props = $props();
</script>

<Primitive data-variant={variant} class={className} {...rest} />
