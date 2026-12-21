<script lang="ts">
  import { FieldDescription as Primitive } from "@ui-sdk/svelte/field";
  import type { ComponentProps } from "svelte";

  type Props = ComponentProps<typeof Primitive>;

  let { class: className = "", ...rest }: Props = $props();
</script>

<Primitive class={className} {...rest} />
