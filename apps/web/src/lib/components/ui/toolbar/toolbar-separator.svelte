<script lang="ts">
  import { ToolbarSeparator as Primitive } from "@ui-sdk/svelte/toolbar";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class={className} {...rest} />
