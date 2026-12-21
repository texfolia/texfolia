<script lang="ts">
  import { Tooltip as Primitive } from "@ui-sdk/svelte/tooltip";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { delay = 350, ...rest }: Props = $props();
</script>

<Primitive {delay} {...rest} />
